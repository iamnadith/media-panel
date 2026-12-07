'use client';

import useSwrInfinite, { unstable_serialize } from 'swr/infinite';
import { type Cache, useSWRConfig } from 'swr';
import {
  ReactNode, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState,
  useSyncExternalStore,
} from 'react';
import AppGrid from '@/components/AppGrid';
import Spinner from '@/components/Spinner';
import { getMediaPageAction } from '@/media/actions';
import { Media, parseCachedMediaItemsDates } from '.';
import type { MediaPage } from './query';
import { getGridLayoutGroups } from './grid-layout-groups';
import { getPublicFeedPageUrl } from './public-feed-page-url';
import {
  DETAIL_NAVIGATION_GRACE_MS, DETAIL_NAVIGATION_START_EVENT,
} from './detail-navigation-status';
import { MediaSetCategory } from '../category';
import type { MediaQueryOptions } from '@/db';
import { clsx } from 'clsx/lite';
import useVisibility from '@/utility/useVisibility';
import { SortBy } from './sort';
import { SHUFFLE_RELOAD_PENDING } from './sort/reload';
import { SWR_KEYS } from '@/swr';
import { useAppText } from '@/i18n/state/client';
import {
  getSavedMediaFeedPosition,
  hasMediaScrollAnchor,
  MEDIA_FEED_PAGE_COMMITTED_EVENT,
  useMediaFeedRestorationAnchor,
} from './useMediaScrollRestoration';
import {
  createDeletedMediaPageFilter,
  filterDeletedMedia,
  getDeletedMediaIds,
  getDeletedMediaSnapshot,
  getServerDeletedMediaSnapshot,
  subscribeToDeletedMedia,
} from './deletion-feed-sync';

const SIZE_KEY_SEPARATOR = '__';
const GRID_BACKGROUND_LOAD_FALLBACK_DELAY_MS = 180;
const GRID_PAGE_TIMEOUT_MS = 25_000;
const GRID_BACKGROUND_RETRY_DELAY_MS = 500;
const GRID_PAGE_RECOVERY_DELAYS_MS = [2_000, 8_000];
const GRID_PAGE_RECOVERY_MAX_DELAY_MS = 30_000;
const MAX_TIMER_DELAY_MS = 2_147_483_647;
const getSizeFromKey = (key: string) =>
  Number(key.slice(key.lastIndexOf(SIZE_KEY_SEPARATOR) + SIZE_KEY_SEPARATOR.length));

class TransientGridResponseError extends Error {
  constructor(message: string, readonly retryAt = 0) { super(message); }
}
class CancelledGridPage extends Error {
  constructor(readonly pageKey: string, readonly background: boolean) {
    super('Grid loading stopped before the page finished');
  }
}

type GridPageRequest = {
  pageKey: string
  controller: AbortController
  foreground: AbortController
  background: boolean
};

function getGridRetryAt(response: Response) {
  const retryAfter = response.headers?.get('retry-after')?.trim();
  if (retryAfter) {
    const retryAt = /^\d+$/.test(retryAfter)
      ? Date.now() + Number(retryAfter) * 1_000
      : Date.parse(retryAfter);
    if (Number.isFinite(retryAt)) { return retryAt; }
  }
  return response.status === 429 ? Date.now() + GRID_PAGE_RECOVERY_DELAYS_MS[0] : 0;
}

const waitForGridRetry = (signal: AbortSignal, foreground: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) { reject(signal.reason); return; }
  if (foreground.aborted) { resolve(); return; }
  const clear = () => {
    window.clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    foreground.removeEventListener('abort', retry);
  };
  const abort = () => {
    clear();
    reject(signal.reason);
  };
  const retry = () => {
    clear();
    resolve();
  };
  const timer = window.setTimeout(retry, GRID_BACKGROUND_RETRY_DELAY_MS);
  signal.addEventListener('abort', abort, { once: true });
  foreground.addEventListener('abort', retry, { once: true });
});

async function fetchPublicFeedPage(
  options: MediaQueryOptions,
  { controller, foreground, background }: GridPageRequest,
  view: 'grid' | 'full' | undefined,
): Promise<MediaPage> {
  const url = getPublicFeedPageUrl(options, view);
  const timeout = window.setTimeout(() => controller.abort(), GRID_PAGE_TIMEOUT_MS);

  const request = async (): Promise<MediaPage> => {
    const priority = background && !foreground.signal.aborted ? 'low' : 'auto';
    const response = await fetch(url, { signal: controller.signal, priority });
    if (response.redirected) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error('Grid page request unexpectedly redirected');
    }
    if ([408, 429, 500, 502, 503, 504].includes(response.status)) {
      const retryAt = getGridRetryAt(response);
      await response.body?.cancel().catch(() => undefined);
      throw new TransientGridResponseError(
        `Temporary grid page failure (${response.status})`, retryAt,
      );
    }
    if (!response.ok) { throw new Error(`Grid page request failed (${response.status})`); }
    const page: Partial<MediaPage> | null = await response.json().catch(error => {
      if (error instanceof SyntaxError) {
        throw new TransientGridResponseError('Grid page returned invalid JSON');
      }
      throw error;
    });
    if (!Array.isArray(page?.photos) || typeof page.hasMore !== 'boolean') {
      throw new TransientGridResponseError('Grid page returned invalid pagination data');
    }
    if (options.sortBy === 'shuffle' && page.hasMore &&
        (typeof page.shuffleAfterId !== 'string' || !page.shuffleAfterId ||
          page.shuffleAfterId === options.shuffleAfterId)) {
      throw new TransientGridResponseError('Shuffled grid page did not advance');
    }
    return { photos: page.photos, hasMore: page.hasMore, shuffleAfterId: page.shuffleAfterId };
  };
  const canRetry = (error: unknown) =>
    (error instanceof TypeError ||
      (error instanceof TransientGridResponseError && error.retryAt <= Date.now())) &&
    !controller.signal.aborted && navigator.onLine;
  try {
    const page = await request().catch(error => {
      // A connection can drop before headers arrive or while the body is
      // streaming. Retry the same offset once within its original deadline.
      if (!canRetry(error)) { throw error; }
      return request();
    }).catch(async error => {
      if (!background || !canRetry(error)) { throw error; }
      // A rolling restart can outlast two attempts made back-to-back.
      // Keep the same offset pending through a short, cancellable delay.
      await waitForGridRetry(controller.signal, foreground.signal);
      if (!canRetry(error)) { throw error; }
      return request();
    });
    return { ...page, photos: parseCachedMediaItemsDates(page.photos) };
  } catch (error) {
    if (controller.signal.reason instanceof CancelledGridPage) {
      throw controller.signal.reason;
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

// Keep the pages already seen in this tab across a detail-route unmount. A
// saved page count alone makes SWR rebuild each page before the clicked card
// exists, so scroll restoration visibly advances through the feed.
const MAX_REMEMBERED_FEEDS = 8;
const MAX_REMEMBERED_MEDIA = 6000;
const rememberedFeeds = new Map<string, {
  pages: MediaPage[]
  count: number
  cache: Cache
  grid?: ContinuousGrid
}>();
const activeFeeds = new Map<string, number>();
const activeGridRequests = new Map<string, Set<GridPageRequest>>();
const cancelGridRequests = (feedKey: string) => {
  activeGridRequests.get(feedKey)?.forEach(({ pageKey, controller, background }) => {
    controller.abort(new CancelledGridPage(pageKey, background));
  });
};

const getFeedPageKey = (key: string, index: number) =>
  `${SWR_KEYS.INFINITE_MEDIA_SCROLL}-${key}${SIZE_KEY_SEPARATOR}${index}`;

const recordRememberedFeed = (key: string, pages: MediaPage[], cache: Cache, grid?: ContinuousGrid) => {
  rememberedFeeds.set(key, {
    pages,
    count: pages.reduce((total, page) => total + page.photos.length, 0),
    cache,
    grid: grid && matchesPagePrefix(grid.pages, pages) ? grid : undefined,
  });
};

const pruneRememberedFeeds = () => {
  let total = 0;
  let countToKeep = rememberedFeeds.size;
  rememberedFeeds.forEach(feed => { total += feed.count; });
  for (const [key, { count, pages, cache }] of rememberedFeeds) {
    if (countToKeep <= MAX_REMEMBERED_FEEDS &&
      total <= MAX_REMEMBERED_MEDIA) { break; }
    // Allow the deepest recently visited feed to restore in full.
    if (activeFeeds.has(key) || rememberedFeeds.size === 1) { continue; }
    const cacheKey = unstable_serialize(index => getFeedPageKey(key, index));
    countToKeep--;
    total -= count;
    // Pending evictions get temporary space until SWR writes its final page
    // and aggregate entries. Continue pruning other feeds if the remaining
    // cache is still over budget.
    if (cache.get(cacheKey)?.isValidating) { continue; }
    const lastPageIndex = Math.max(pages.length, cache.get(cacheKey)?.data?.length ?? 0);
    rememberedFeeds.delete(key);
    cache.delete(cacheKey);
    for (let index = 0; index <= lastPageIndex; index++) {
      cache.delete(getFeedPageKey(key, index));
    }
  }
};

export type RevalidateMedia = (
  photoId: string,
  revalidateRemainingMedia?: boolean,
) => Promise<any>;

const addStorageUrl = (seen: Set<string>, photo: Media) => {
  const url = photo.url.toLowerCase();
  if (seen.has(url)) { return false; }
  seen.add(url);
  return true;
};

type ContinuousGrid = {
  initial: Media[]
  pages: MediaPage[]
  photos: Media[]
  layoutGroups: Media[][]
  ids: Set<string>
  storageUrls: Set<string>
};

const matchesPagePrefix = (prefix: MediaPage[], pages: MediaPage[]) =>
  prefix.length <= pages.length && prefix.every((page, index) => page === pages[index]);

type PagedMedia = {
  pages: MediaPage[]
  photosByPage: Media[][]
  storageUrls: Set<string>
};

const usePagedMedia = (pages: MediaPage[] | undefined) => {
  const [snapshot, setSnapshot] = useState<PagedMedia>();
  if (snapshot?.pages === pages) { return snapshot?.photosByPage; }
  if (!pages) {
    setSnapshot(undefined);
    return;
  }

  // Earlier Full-view batches can retain their exact card arrays when the
  // API appends a page. Rebuild if an earlier page changed because it may
  // have added or released a URL used by a later batch.
  const prefix = snapshot && matchesPagePrefix(snapshot.pages, pages) ? snapshot : undefined;
  const photosByPage = prefix ? prefix.photosByPage.slice() : [];
  const storageUrls = new Set(prefix?.storageUrls);
  for (let index = photosByPage.length; index < pages.length; index++) {
    photosByPage.push(pages[index].photos.filter(photo => addStorageUrl(storageUrls, photo)));
  }
  setSnapshot({ pages, photosByPage, storageUrls });
  return photosByPage;
};

const mergeContinuousGrid = (initial: Media[], pages: MediaPage[], previous?: ContinuousGrid): ContinuousGrid => {
  // Revalidation can replace an earlier page. Rebuild deduplication in that
  // case, since a card dropped from that page can make a later card visible.
  const prefix = previous && matchesPagePrefix(previous.pages, pages) && (
    previous.initial === initial || (previous.initial.length === initial.length &&
      previous.initial.every((photo, index) => photo.id === initial[index].id))
  ) ? previous : undefined;
  if (prefix?.initial === initial && prefix.pages.length === pages.length) { return { ...prefix, pages }; }
  // A page can advance the cursor without adding a card. Keep the displayed
  // arrays and lookup sets shared until a change actually needs a new copy.
  let photos = prefix?.photos ?? [];
  if (prefix && prefix.initial !== initial) {
    // Next can deliver new objects for the initial cards on Back. Refresh
    // those cards while keeping the fetched suffix and its deduplicated keys.
    photos = photos.slice();
    const initialIds = new Set<string>();
    for (const photo of initial) {
      if (initialIds.has(photo.id)) { continue; }
      photos[initialIds.size] = photo;
      initialIds.add(photo.id);
    }
    if (prefix.pages.length === pages.length) {
      const layoutGroups = getGridLayoutGroups(photos, prefix.layoutGroups);
      return { ...prefix, initial, pages, photos, layoutGroups };
    }
  }
  let ids = prefix?.ids ?? new Set<string>();
  let storageUrls = prefix?.storageUrls ?? new Set<string>();
  const append = (photo: Media) => {
    if (ids.has(photo.id)) { return; }
    if (ids === prefix?.ids) { ids = new Set(ids); }
    if (photos === prefix?.photos) { photos = photos.slice(); }
    ids.add(photo.id);
    photos.push(photo);
  };
  // Initial SSR cards participate only in ID deduplication. Fetched URLs
  // must be recorded even when an existing ID already owns the display slot.
  if (!prefix) { initial.forEach(append); }
  for (let index = prefix?.pages.length ?? 0; index < pages.length; index++) {
    for (const photo of pages[index].photos) {
      const url = photo.url.toLowerCase();
      if (storageUrls.has(url)) { continue; }
      if (storageUrls === prefix?.storageUrls) { storageUrls = new Set(storageUrls); }
      storageUrls.add(url);
      append(photo);
    }
  }
  const layoutGroups = prefix && photos === prefix.photos
    ? prefix.layoutGroups
    : getGridLayoutGroups(
      photos, previous?.layoutGroups, prefix?.initial === initial ? prefix.photos.length : 0,
    );
  return { initial, pages, photos, layoutGroups, ids, storageUrls };
};

const useContinuousGrid = (initial: Media[] | undefined, pages: MediaPage[], remembered?: ContinuousGrid) => {
  const [grid, setGrid] = useState(() => initial && mergeContinuousGrid(initial, pages, remembered));
  if (!initial) {
    if (grid) { setGrid(undefined); }
    return undefined;
  }
  if (grid?.initial === initial && grid.pages === pages) { return grid; }
  // Derive before rendering children, including on Back when cached pages
  // are already present. Deferred or interrupted renders can reuse the
  // previous snapshot because the append path leaves its sets untouched.
  const next = mergeContinuousGrid(initial, pages, grid);
  setGrid(next);
  return next;
};

export default function InfiniteMediaScroll({
  cacheKey,
  initialOffset,
  itemsPerPage,
  initialItemsPerPage = itemsPerPage,
  sortBy,
  sortWithPriority,
  shuffleSeed,
  initialShuffleAfterId,
  excludeFromFeeds,
  query,
  excludeIds,
  album,
  category,
  contentType,
  performer,
  recent,
  studio,
  year,
  camera,
  lens,
  tag,
  recipe,
  film,
  focal,
  wrapMoreButtonInGrid,
  initialGridPhotos,
  autoLoadRemaining = false,
  publicPageView,
  loadAheadViewports = 2,
  startImmediately = false,
  useCachedMedia = true,
  restoreCachedPagesOnRemount = false,
  includeHiddenMedia,
  includeMissingStorageStatus,
  children,
}: {
  initialOffset: number
  itemsPerPage: number
  initialItemsPerPage?: number
  sortBy?: SortBy
  sortWithPriority?: boolean
  shuffleSeed?: string
  initialShuffleAfterId?: string
  excludeFromFeeds?: boolean
  query?: string
  excludeIds?: string[]
  cacheKey: string
  wrapMoreButtonInGrid?: boolean
  initialGridPhotos?: Media[]
  autoLoadRemaining?: boolean
  publicPageView?: 'grid' | 'full'
  loadAheadViewports?: number
  startImmediately?: boolean
  useCachedMedia?: boolean
  restoreCachedPagesOnRemount?: boolean
  includeHiddenMedia?: boolean
  includeMissingStorageStatus?: boolean
  children: (props: {
    key: string
    photos: Media[]
    photoLayoutGroups?: Media[][]
    initialViewportCardIndex?: number
    onLastMediaVisible?: () => void
    revalidateMedia?: RevalidateMedia
  }) => ReactNode
} & MediaSetCategory) {
  const excludedIdsKey = excludeIds?.join(',') ?? 'none';
  const snapshotKey = JSON.stringify({
    cacheKey, initialOffset, itemsPerPage, initialItemsPerPage, sortBy, sortWithPriority,
    shuffleSeed, initialShuffleAfterId,
    excludeFromFeeds, query, camera, lens, tag, recipe, film, focal,
    album, category, contentType, performer, recent, studio, year,
    includeHiddenMedia, includeMissingStorageStatus, publicPageView, useCachedMedia,
  });
  const feedKey = `${snapshotKey}-exclude-${excludedIdsKey}`;
  const rememberedFeed = restoreCachedPagesOnRemount
    ? rememberedFeeds.get(feedKey)
    : undefined;
  const rememberedPages = rememberedFeed?.pages;
  const { cache } = useSWRConfig();
  const deletedMediaSnapshot = useSyncExternalStore(
    subscribeToDeletedMedia,
    getDeletedMediaSnapshot,
    getServerDeletedMediaSnapshot,
  );
  const [{ initialViewportCardIndex, initialReplay }] = useState(() => {
    if (!rememberedFeed) { return {}; }
    const saved = getSavedMediaFeedPosition(shuffleSeed);
    const grid = rememberedFeed.grid;
    // Mount the selected batch before restoration measures the exact row.
    const index = saved?.anchorId && initialGridPhotos && grid &&
      initialGridPhotos.length === grid.initial.length &&
      initialGridPhotos.every((photo, index) => photo.id === grid.initial[index].id)
      ? grid.photos.findIndex(photo => photo.id === saved.anchorId)
      : -1;
    const isRestoring = saved && (saved.anchorId || saved.top > 0);
    return {
      initialViewportCardIndex: index >= 0 ? index : undefined,
      initialReplay: isRestoring && rememberedFeed.cache !== cache
        ? { cache, feedKey, pages: rememberedFeed.pages }
        : undefined,
    };
  });
  const replay = useRef(initialReplay);
  const initialPageCountRef = useRef(Math.max(1, rememberedPages?.length ?? 0));
  const canWarmInitialGridPage = publicPageView === 'grid' && startImmediately &&
    autoLoadRemaining && Boolean(initialGridPhotos?.length);
  const [hasStartedLoading, setHasStartedLoading] = useState(
    (startImmediately && !canWarmInitialGridPage) || Boolean(rememberedPages?.length),
  );
  const initialPageRequested = useRef(hasStartedLoading);
  const [waitingForShuffleReload, setWaitingForShuffleReload] = useState(() =>
    Boolean(shuffleSeed && typeof document !== 'undefined' &&
      document.documentElement.hasAttribute(SHUFFLE_RELOAD_PENDING)),
  );
  const backgroundPageKey = useRef<string | undefined>(undefined);
  const usesPublicFeedPages = Boolean(publicPageView) && useCachedMedia &&
    !includeHiddenMedia && !includeMissingStorageStatus;
  const pageOptions = useMemo(() => ({
    sortBy,
    sortWithPriority,
    ...(shuffleSeed && { shuffleSeed }),
    excludeFromFeeds,
    query,
    excludeIds,
    hidden: includeHiddenMedia ? 'include' as const : 'exclude' as const,
    includeMissingStorageStatus,
    album, category, contentType, performer, recent, studio, year,
    camera, lens, tag, recipe, film, focal,
  }), [
    sortBy, sortWithPriority, shuffleSeed, excludeFromFeeds, query, excludeIds,
    includeHiddenMedia, includeMissingStorageStatus, album, category,
    contentType, performer, recent, studio, year, camera, lens, tag, recipe, film, focal,
  ]);
  const firstPageOptions = useMemo(() => ({
    ...pageOptions,
    offset: shuffleSeed && initialShuffleAfterId ? 0 : initialOffset,
    ...(shuffleSeed && initialShuffleAfterId && { shuffleAfterId: initialShuffleAfterId }),
    limit: initialItemsPerPage,
  }), [initialItemsPerPage, initialOffset, initialShuffleAfterId, pageOptions, shuffleSeed]);
  const [pausedFeed, setPausedFeed] = useState<string>();
  const navigationPause = useRef<{ key: string, timer: number } | undefined>(undefined);
  const isNavigationPaused = pausedFeed === feedKey;

  const pauseForNavigation = useCallback(() => {
    if (!usesPublicFeedPages) { return; }
    window.clearTimeout(navigationPause.current?.timer);
    const timer = window.setTimeout(() => {
      navigationPause.current = undefined;
      setPausedFeed(undefined);
    }, DETAIL_NAVIGATION_GRACE_MS);
    navigationPause.current = { key: feedKey, timer };
    setPausedFeed(feedKey);
    // The router can leave the feed mounted while the detail response streams.
    cancelGridRequests(feedKey);
  }, [feedKey, usesPublicFeedPages]);

  useEffect(() => {
    if (!usesPublicFeedPages) { return; }
    // Header controls and initial Full cards are outside the paginated list.
    window.addEventListener(DETAIL_NAVIGATION_START_EVENT, pauseForNavigation);
    return () => window.removeEventListener(
      DETAIL_NAVIGATION_START_EVENT, pauseForNavigation,
    );
  }, [pauseForNavigation, usesPublicFeedPages]);

  useEffect(() => () => {
    window.clearTimeout(navigationPause.current?.timer);
    navigationPause.current = undefined;
  }, []);
  
  const { utility } = useAppText();

  useEffect(() => {
    if (!waitingForShuffleReload) { return; }
    const root = document.documentElement;
    const resume = () => {
      if (!root.hasAttribute(SHUFFLE_RELOAD_PENDING)) { setWaitingForShuffleReload(false); }
    };
    const observer = new MutationObserver(resume);
    observer.observe(root, { attributes: true, attributeFilter: [SHUFFLE_RELOAD_PENDING] });
    resume();
    return () => observer.disconnect();
  }, [waitingForShuffleReload]);

  const keyGenerator = useCallback(
    (size: number, prev: MediaPage | null) => {
      if (waitingForShuffleReload || !hasStartedLoading || (prev && !prev.hasMore)) { return null; }
      return getFeedPageKey(feedKey, size);
    }, [feedKey, hasStartedLoading, waitingForShuffleReload]);

  const fetcher = useCallback(async (keyWithSize: string) => {
    const pageIndex = getSizeFromKey(keyWithSize);
    // SWR's visual fallback lacks the individual page entries in a new
    // provider. Back can restore those locally from a saved card or offset.
    const snapshot = replay.current;
    if (snapshot?.cache === cache && snapshot.feedKey === feedKey && !cache.get(keyWithSize)?.data) {
      const saved = snapshot.pages[pageIndex];
      if (saved) { return saved; }
    }
    // Even a failed first request leaves SWR entries behind. Register it
    // before fetching so abandoned searches and feeds share the cache limit.
    if (restoreCachedPagesOnRemount && !rememberedFeeds.has(feedKey)) {
      recordRememberedFeed(feedKey, [], cache);
    }
    // SWR writes each page before fetching the next one. Use the raw SQL
    // boundary even if some rows did not survive parsing or deduplication.
    const shuffleAfterId = shuffleSeed && pageIndex > 0 &&
      (cache.get(getFeedPageKey(feedKey, pageIndex - 1))?.data as MediaPage | undefined)
        ?.shuffleAfterId;
    const gridRequest = usesPublicFeedPages
      ? {
        pageKey: keyWithSize,
        controller: new AbortController(),
        foreground: new AbortController(),
        background: backgroundPageKey.current === keyWithSize,
      }
      : undefined;
    const pauseWhenHidden = gridRequest?.background && (() => {
      if (document.hidden) {
        gridRequest.controller.abort(new CancelledGridPage(keyWithSize, true));
      }
    });
    const pauseWhenOffline = gridRequest && (() => {
      if (!navigator.onLine) {
        gridRequest.controller.abort(new CancelledGridPage(keyWithSize, gridRequest.background));
      }
    });
    if (gridRequest) {
      const requests = activeGridRequests.get(feedKey) ?? new Set();
      requests.add(gridRequest);
      activeGridRequests.set(feedKey, requests);
    }
    if (pauseWhenHidden) {
      document.addEventListener('visibilitychange', pauseWhenHidden);
      pauseWhenHidden();
    }
    if (pauseWhenOffline) {
      window.addEventListener('offline', pauseWhenOffline);
      pauseWhenOffline();
    }
    try {
      if (gridRequest && navigationPause.current?.key === feedKey) {
        throw new CancelledGridPage(keyWithSize, gridRequest.background);
      }
      const options = pageIndex === 0 ? firstPageOptions : {
        ...pageOptions,
        offset: shuffleAfterId ? 0 : initialOffset + initialItemsPerPage +
          (pageIndex - 1) * itemsPerPage,
        ...(shuffleAfterId && { shuffleAfterId }),
        limit: itemsPerPage,
      };
      const page = gridRequest
        ? await fetchPublicFeedPage(options, gridRequest, publicPageView)
        : await getMediaPageAction(options, useCachedMedia);
      failedPageKeysRef.current.delete(keyWithSize);
      return page;
    } catch (error) {
      failedPageKeysRef.current.add(keyWithSize);
      throw error;
    } finally {
      if (pauseWhenHidden) { document.removeEventListener('visibilitychange', pauseWhenHidden); }
      if (pauseWhenOffline) { window.removeEventListener('offline', pauseWhenOffline); }
      if (gridRequest) {
        const requests = activeGridRequests.get(feedKey);
        if (requests?.delete(gridRequest) && requests.size === 0) {
          activeGridRequests.delete(feedKey);
        }
      }
    }
  }, [
    usesPublicFeedPages,
    publicPageView,
    cache,
    feedKey,
    restoreCachedPagesOnRemount,
    useCachedMedia,
    pageOptions,
    firstPageOptions,
    shuffleSeed,
    initialOffset,
    initialItemsPerPage,
    itemsPerPage,
  ]);

  const finishRememberedFeedRequest = (didLoadPages: boolean) => {
    if (!restoreCachedPagesOnRemount) { return; }
    if (didLoadPages) { replay.current = undefined; }
    // SWR publishes the final request state and then clears mutation metadata
    // in its promise chain. Evict after both writes, even after unmount.
    window.setTimeout(() => {
      if (didLoadPages && !activeFeeds.has(feedKey)) {
        const key = unstable_serialize(index => getFeedPageKey(feedKey, index));
        const loadedPages = cache.get(key)?.data as MediaPage[] | undefined;
        if (loadedPages?.length) {
          const previous = rememberedFeeds.get(feedKey);
          recordRememberedFeed(feedKey, loadedPages, cache, previous?.cache === cache ? previous.grid : undefined);
        }
      }
      pruneRememberedFeeds();
    }, 0);
  };

  const { data, isLoading, isValidating, error, mutate, setSize } =
    useSwrInfinite<MediaPage>(
      keyGenerator,
      fetcher,
      {
        initialSize: initialPageCountRef.current,
        fallbackData: rememberedPages,
        revalidateFirstPage: false,
        // A long full-page feed may contain hundreds of already-rendered
        // pages. Revalidating every page on focus/reconnect creates a burst
        // of server actions when a mobile browser resumes and can take down
        // the route. New pages are fetched FIFO; an explicit retry handles a
        // failed page without refetching the whole feed.
        revalidateOnFocus: false,
        revalidateOnReconnect: false,
        shouldRetryOnError: false,
        dedupingInterval: 30_000,
        onSuccess: () => finishRememberedFeedRequest(true),
        onError: () => finishRememberedFeedRequest(false),
        onDiscarded: () => finishRememberedFeedRequest(false),
      },
    );
  const currentPages = useRef(data);
  useLayoutEffect(() => { currentPages.current = data; }, [data]);

  const buttonContainerRef = useRef<HTMLDivElement>(null);
  const loadingPageRef = useRef(false);
  const queuedAdvanceRef = useRef(false);
  const failedPageKeysRef = useRef(new Set<string>());
  const pageRecoveryRef = useRef<{
    feedKey: string
    pageCount: number
    attempts: number
    usedUrgentRetry: boolean
  } | undefined>(undefined);
  const [isMoreButtonVisible, setIsMoreButtonVisible] = useState(false);
  const [isRequestPending, setIsRequestPending] = useState(false);
  const restorationAnchor = useMediaFeedRestorationAnchor(cacheKey);
  
  const loadAheadPx = typeof window === 'undefined'
    ? 800
    : Math.max(800, window.innerHeight * loadAheadViewports);

  const pages = useMemo(
    () => (data ?? []).filter((page): page is MediaPage => Boolean(page)),
    [data],
  );
  // SWR updates are synchronous external-store notifications. Let React yield
  // while reconciling large, automatically appended grids. Cached pages are
  // available on the first render, and an empty feed can show its first page
  // immediately. Once SSR cards exist, even the first append can yield.
  const deferGridAppends = initialGridPhotos !== undefined && autoLoadRemaining;
  const deferredPages = useDeferredValue(deferGridAppends ? pages : undefined);
  const visiblePages = deferredPages && (deferredPages.length > 0 || initialGridPhotos?.length)
    ? deferredPages : pages;
  const deletedMediaIds = useMemo(
    () => getDeletedMediaIds(deletedMediaSnapshot), [deletedMediaSnapshot],
  );
  const filterDisplayPage = useMemo(
    () => createDeletedMediaPageFilter<MediaPage>(deletedMediaIds), [deletedMediaIds],
  );
  const displayInitialGridPhotos = useMemo(() => initialGridPhotos &&
    filterDeletedMedia(initialGridPhotos, deletedMediaIds), [deletedMediaIds, initialGridPhotos]);
  const displaySourcePages = useMemo(() => {
    if (!deletedMediaIds.size) { return visiblePages; }
    const filtered = visiblePages.map(filterDisplayPage);
    return filtered.some((page, index) => page !== visiblePages[index]) ? filtered : visiblePages;
  }, [deletedMediaIds, filterDisplayPage, visiblePages]);
  const gridCommitPending = visiblePages !== pages;
  const isPageRequestActive = isLoading || isValidating || isRequestPending;
  // Overlap the next metadata request with rendering one appended page.
  // Stop when two batches are waiting so a slow device can catch up.
  const isRenderBacklogged = gridCommitPending && pages.length - visiblePages.length !== 1;
  const isPageRequestBlocked = isNavigationPaused || isPageRequestActive || isRenderBacklogged;
  const isLoadingOrValidating = isPageRequestActive || gridCommitPending ||
    isNavigationPaused || (waitingForShuffleReload && hasStartedLoading);

  useEffect(() => {
    if (!restoreCachedPagesOnRemount && !usesPublicFeedPages) { return; }
    activeFeeds.set(feedKey, (activeFeeds.get(feedKey) ?? 0) + 1);
    return () => {
      const remaining = (activeFeeds.get(feedKey) ?? 1) - 1;
      if (remaining) { activeFeeds.set(feedKey, remaining); }
      else { activeFeeds.delete(feedKey); }
      pruneRememberedFeeds();
      // An immediate remount or another view of the same feed can still use
      // this request. Let those effects register before cancelling.
      queueMicrotask(() => {
        if (!activeFeeds.has(feedKey)) { cancelGridRequests(feedKey); }
      });
    };
  }, [feedKey, restoreCachedPagesOnRemount, usesPublicFeedPages]);

  const continuousGrid = useContinuousGrid(
    displayInitialGridPhotos,
    displaySourcePages,
    rememberedFeed?.grid,
  );
  useEffect(() => {
    if (restoreCachedPagesOnRemount && pages.length > 0) {
      rememberedFeeds.delete(feedKey);
      recordRememberedFeed(feedKey, pages, cache, continuousGrid);
      pruneRememberedFeeds();
    }
  }, [cache, continuousGrid, pages, restoreCachedPagesOnRemount, feedKey]);

  const continuousGridPhotos = continuousGrid?.photos;
  const pagedMedia = usePagedMedia(continuousGridPhotos ? undefined : displaySourcePages);
  const displayPages = continuousGridPhotos ? [continuousGridPhotos] : pagedMedia ?? [];

  const isFinished = pages.at(-1)?.hasMore === false;
  useEffect(() => {
    if (!visiblePages.length) { return; }
    window.dispatchEvent(new CustomEvent(MEDIA_FEED_PAGE_COMMITTED_EVENT, {
      detail: { cacheKey, href: window.location.href },
    }));
  }, [cacheKey, feedKey, visiblePages.length]);
  useEffect(() => {
    if (!isFinished || error || isLoadingOrValidating) { return; }
    window.dispatchEvent(new CustomEvent('media-feed-exhausted', {
      detail: { cacheKey, feedKey, href: window.location.href },
    }));
  }, [cacheKey, feedKey, error, isFinished, isLoadingOrValidating]);

  const runPageRequest = useCallback((request: () => Promise<unknown>) => {
    loadingPageRef.current = true;
    setIsRequestPending(true);
    void request().catch(() => undefined).finally(() => {
      loadingPageRef.current = false;
      setIsRequestPending(false);
    });
  }, []);

  const promoteBackgroundPage = useCallback(() => {
    const key = backgroundPageKey.current;
    if (!key) { return; }
    backgroundPageKey.current = undefined;
    // Keep a body already in transit. Promote the next attempt and wake any
    // backoff for this page as soon as the viewport needs it.
    activeGridRequests.get(feedKey)?.forEach(request => {
      if (request.pageKey === key) { request.foreground.abort(); }
    });
  }, [feedKey]);

  const startInitialPage = useCallback((background = false) => {
    if (navigationPause.current?.key === feedKey) { return; }
    if (initialPageRequested.current) {
      if (!background) { promoteBackgroundPage(); }
      return;
    }
    initialPageRequested.current = true;
    if (background) { backgroundPageKey.current = getFeedPageKey(feedKey, 0); }
    setHasStartedLoading(true);
  }, [feedKey, promoteBackgroundPage]);

  const advancePage = useCallback((background: boolean) => {
    if (navigationPause.current?.key === feedKey ||
        !hasStartedLoading || !pages.length || error || isFinished) { return; }
    // A fast gesture can cross the sentinel while the previous page is still
    // in flight. Keep one bounded request queued instead of dropping the
    // signal and leaving the user at the end of the rendered feed.
    if (isPageRequestBlocked || loadingPageRef.current) {
      if (!background) { promoteBackgroundPage(); }
      queuedAdvanceRef.current = true;
      return;
    }
    backgroundPageKey.current = background ? getFeedPageKey(feedKey, pages.length) : undefined;
    runPageRequest(() => setSize(pages.length + 1));
  }, [
    error, feedKey, hasStartedLoading, isFinished, isPageRequestBlocked,
    setSize, pages.length, promoteBackgroundPage, runPageRequest,
  ]);
  const advance = useCallback(() => advancePage(false), [advancePage]);

  useEffect(() => {
    if (isPageRequestBlocked) { return; }
    const hadQueuedAdvance = queuedAdvanceRef.current;
    queuedAdvanceRef.current = false;
    if (hadQueuedAdvance && !isFinished && !error) { advance(); }
  }, [advance, error, isFinished, isPageRequestBlocked]);

  useEffect(() => {
    const shouldStartInitialPage = canWarmInitialGridPage && !hasStartedLoading;
    if (!autoLoadRemaining || (!shouldStartInitialPage && !pages.length) ||
        waitingForShuffleReload || isFinished || isPageRequestBlocked || error) { return; }
    let timer: number | undefined;
    let idle: number | undefined;
    const cancel = () => {
      window.clearTimeout(timer);
      if (idle !== undefined) { window.cancelIdleCallback?.(idle); }
      timer = idle = undefined;
    };
    const load = () => {
      if (document.hidden || !navigator.onLine || loadingPageRef.current) { return; }
      if (shouldStartInitialPage) { startInitialPage(true); }
      else { advancePage(true); }
    };
    const schedule = () => {
      cancel();
      if (document.hidden || !navigator.onLine) { return; }
      const preloadUrl = shouldStartInitialPage && usesPublicFeedPages
        ? getPublicFeedPageUrl(firstPageOptions, publicPageView)
        : undefined;
      if (preloadUrl &&
          Array.from(document.querySelectorAll<HTMLLinkElement>(
            'link[rel="preload"][as="fetch"][crossorigin="anonymous"]',
          )).some(link => link.getAttribute('href') === preloadUrl)) {
        // Join the browser's existing preload as soon as the grid hydrates.
        load();
        return;
      }
      // Keep one sequential request and yield between batches. The viewport
      // sentinel can still start that same page immediately on a fast scroll.
      if (window.requestIdleCallback) {
        idle = window.requestIdleCallback(load, { timeout: 500 });
      } else {
        timer = window.setTimeout(load, GRID_BACKGROUND_LOAD_FALLBACK_DELAY_MS);
      }
    };
    schedule();
    document.addEventListener('visibilitychange', schedule);
    window.addEventListener('pageshow', schedule);
    window.addEventListener('online', schedule);
    window.addEventListener('offline', cancel);
    return () => {
      cancel();
      document.removeEventListener('visibilitychange', schedule);
      window.removeEventListener('pageshow', schedule);
      window.removeEventListener('online', schedule);
      window.removeEventListener('offline', cancel);
    };
  }, [advancePage, autoLoadRemaining, canWarmInitialGridPage, error, firstPageOptions,
    hasStartedLoading, isFinished, isPageRequestBlocked, pages.length, publicPageView,
    startInitialPage, usesPublicFeedPages, waitingForShuffleReload]);

  const retryFailedPage = useCallback((background = false) => {
    if (navigationPause.current?.key === feedKey || loadingPageRef.current) { return; }
    if (error instanceof TransientGridResponseError && error.retryAt > Date.now()) { return; }
    backgroundPageKey.current = background && error instanceof CancelledGridPage
      ? error.pageKey
      : undefined;
    runPageRequest(() => mutate(undefined, {
      populateCache: false,
      revalidate: (_page, key) =>
        failedPageKeysRef.current.has(String(key)) ||
        (error instanceof CancelledGridPage && error.pageKey === key),
    }));
  }, [error, feedKey, mutate, runPageRequest]);

  useEffect(() => {
    if (error instanceof CancelledGridPage) {
      if (isLoadingOrValidating) { return; }
      const resumeCancelledPage = () => {
        if (!document.hidden && navigator.onLine) {
          retryFailedPage(error.background && !isMoreButtonVisible && !restorationAnchor);
        }
      };
      resumeCancelledPage();
      document.addEventListener('visibilitychange', resumeCancelledPage);
      window.addEventListener('pageshow', resumeCancelledPage);
      window.addEventListener('online', resumeCancelledPage);
      return () => {
        document.removeEventListener('visibilitychange', resumeCancelledPage);
        window.removeEventListener('pageshow', resumeCancelledPage);
        window.removeEventListener('online', resumeCancelledPage);
      };
    }
    if (!usesPublicFeedPages || isLoadingOrValidating ||
      !(error instanceof TypeError || error instanceof TransientGridResponseError ||
        error?.name === 'AbortError')) { return; }
    if (pageRecoveryRef.current?.feedKey !== feedKey ||
      pageRecoveryRef.current.pageCount !== pages.length) {
      pageRecoveryRef.current = {
        feedKey, pageCount: pages.length, attempts: 0, usedUrgentRetry: false,
      };
    }
    const recovery = pageRecoveryRef.current;
    const needsPageNow = isMoreButtonVisible || Boolean(restorationAnchor);
    const shouldRetry = autoLoadRemaining || needsPageNow;
    // Keep an active feed moving after a longer outage while capping the
    // frequency of requests once the short recovery attempts are exhausted.
    const isUrgent = !recovery.usedUrgentRetry && needsPageNow;
    const delay = isUrgent ? 0 : (GRID_PAGE_RECOVERY_DELAYS_MS[recovery.attempts] ??
      GRID_PAGE_RECOVERY_MAX_DELAY_MS);
    const retryAt = error instanceof TransientGridResponseError ? error.retryAt : 0;
    const serverDeadline = retryAt > Date.now() ? Math.max(retryAt, Date.now() + delay) : 0;
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      if (!shouldRetry || document.hidden || !navigator.onLine) {
        return;
      }
      const scheduledRetryAt = serverDeadline || Date.now() + delay;
      timer = window.setTimeout(() => {
        if (document.hidden || !navigator.onLine || loadingPageRef.current) { return; }
        if (scheduledRetryAt > Date.now()) { schedule(); return; }
        if (isUrgent) { recovery.usedUrgentRetry = true; }
        else { recovery.attempts++; }
        retryFailedPage();
      }, Math.min(MAX_TIMER_DELAY_MS, Math.max(0, scheduledRetryAt - Date.now())));
    };
    const onOnline = () => {
      if (retryAt > Date.now()) { schedule(); return; }
      window.clearTimeout(timer);
      if (shouldRetry && !document.hidden) { retryFailedPage(); }
    };
    schedule();
    window.addEventListener('pageshow', schedule);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', schedule);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pageshow', schedule);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [autoLoadRemaining, error, feedKey, isLoadingOrValidating, isMoreButtonVisible, pages.length,
    restorationAnchor, retryFailedPage, usesPublicFeedPages]);

  const revalidateMedia: RevalidateMedia = useCallback((
    photoId: string,
    revalidateRemainingMedia?: boolean,
  ) => {
    replay.current = undefined;
    const data = currentPages.current;
    const index = (data ?? []).findIndex(page => page?.photos.some(photo => photo.id === photoId));
    return mutate(data, {
      revalidate: (_page: MediaPage | undefined, key: string) => {
        const size = getSizeFromKey(String(key));
        return revalidateRemainingMedia ? size >= index : size === index;
      },
    } as any);
  }, [mutate]);

  const handledDeletedMedia = useRef(new Set<string>());
  useEffect(() => {
    // Shuffle pages keep their original ID cursors. Only ordered offset
    // pages need to be refilled after filtering out a deleted item.
    if (!deletedMediaIds.size || sortBy === 'shuffle' || isPageRequestActive) { return; }
    const pending = new Set([...deletedMediaIds].filter(id => !handledDeletedMedia.current.has(id)));
    if (!pending.size) { return; }
    let firstAffectedId: string | undefined;
    for (const page of currentPages.current ?? []) {
      for (const { id } of page?.photos ?? []) {
        if (!pending.delete(id)) { continue; }
        firstAffectedId ??= id;
        handledDeletedMedia.current.add(id);
      }
      if (!pending.size) { break; }
    }
    // Refresh the suffix once from the earliest deletion. A separate mutation
    // for a later deletion can supersede the earlier refresh in SWR.
    if (firstAffectedId) {
      void revalidateMedia(firstAffectedId, true).catch(error => {
        console.warn('Unable to refresh a feed after media deletion', error);
      });
    }
  }, [deletedMediaIds, isPageRequestActive, pages, revalidateMedia, sortBy]);

  useVisibility({
    ref: buttonContainerRef,
    rootMargin: `${loadAheadPx}px 0px`,
    onVisible: isFinished ? undefined : () => {
      setIsMoreButtonVisible(true);
      if (!hasStartedLoading) { startInitialPage(); }
    },
    onHidden: isFinished ? undefined : () => setIsMoreButtonVisible(false),
  });

  useEffect(() => {
    if (!isMoreButtonVisible || isFinished || isNavigationPaused || error ||
        (isPageRequestBlocked && !backgroundPageKey.current)) { return; }
    let frame: number | undefined;
    const checkLoadAhead = () => {
      frame = undefined;
      const sentinel = buttonContainerRef.current;
      if (sentinel && sentinel.getBoundingClientRect().top <= window.innerHeight + loadAheadPx) {
        if (isPageRequestBlocked) { promoteBackgroundPage(); }
        else { advance(); }
      }
    };
    const onScroll = (event: Event) => {
      const sentinel = buttonContainerRef.current;
      if (!sentinel ||
        (event.target instanceof Element && !event.target.contains(sentinel))) { return; }
      frame ??= window.requestAnimationFrame(checkLoadAhead);
    };
    // A page commit and a fast scroll can both move the sentinel between
    // observer deliveries without producing another threshold crossing.
    // Recheck its live position when the user scrolls within the lead window.
    checkLoadAhead();
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      if (frame !== undefined) { window.cancelAnimationFrame(frame); }
    };
  }, [advance, error, isFinished, isNavigationPaused, isPageRequestBlocked,
    isMoreButtonVisible, loadAheadPx, promoteBackgroundPage]);

  useEffect(() => {
    if (!restorationAnchor || error || isFinished || isLoadingOrValidating ||
      hasMediaScrollAnchor(restorationAnchor, cacheKey)) { return; }
    if (!hasStartedLoading) {
      // Keep the feed loaded after the external anchor request is fulfilled.
      startInitialPage();
    } else if (pages.length > 0 && !loadingPageRef.current) {
      advance();
    }
  }, [
    advance, cacheKey, error, hasStartedLoading, isFinished, isLoadingOrValidating,
    pages.length, restorationAnchor, startInitialPage,
  ]);

  const renderMoreButton =
    <div ref={buttonContainerRef}>
      <button
        type="button"
        onClick={() => {
          if (!hasStartedLoading) {
            startInitialPage();
          } else if (error) {
            retryFailedPage();
          } else {
            advance();
          }
        }}
        disabled={isLoadingOrValidating}
        aria-busy={isLoadingOrValidating}
        aria-label={isLoadingOrValidating ? utility.loadMore : undefined}
        className={clsx(
          'w-full flex justify-center',
          isLoadingOrValidating && 'subtle',
        )}
      >
        {isLoadingOrValidating
          ? <Spinner size={20} />
          : error ? utility.tryAgain : utility.loadMore}
      </button>
    </div>;

  return (
    <>
      {displayPages.map((photos, index) => (
        children({
          key: initialGridPhotos !== undefined ? `${cacheKey}-continuous` : `${cacheKey}-${index}`,
          photos, 
          photoLayoutGroups: continuousGrid?.layoutGroups,
          initialViewportCardIndex,
          onLastMediaVisible: index === displayPages.length - 1
            ? advance
            : undefined,
          revalidateMedia,
        })
      ))}
      {(!isFinished || gridCommitPending) && <div className="mt-4">
        {wrapMoreButtonInGrid
          ? <AppGrid contentMain={renderMoreButton} />
          : renderMoreButton}
      </div>}
    </>
  );
}

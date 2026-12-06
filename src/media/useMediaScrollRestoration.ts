'use client';

import { type RefObject, useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import {
  getMediaSearchQuery, getPathComponents, PATH_FULL_INFERRED, PATH_GRID_INFERRED,
} from '@/app/path';
import { getGridCardsNearViewport, getUntransformedLayoutTop } from './grid-mode-transition';
import { getDormantGridGroupLayout, getGridCardTile } from './grid-layout-groups';
import {
  currentHistoryKey,
  ensureLegacyHistoryTracking,
  subscribeToHistoryEntryChanges,
} from '@/utility/back-navigation';
import { rememberMediaFeedRoute } from './feed-route';

const useMediaLayoutEffect = typeof window === 'undefined'
  ? useEffect
  : useLayoutEffect;

const STORAGE_PREFIX = 'media-panel:scroll:';
const ANCHOR_REQUEST_EVENT = 'media-feed-restore-anchor';
const RESTORE_INACTIVITY_MS = 15_000;
const RESTORE_POINTER_EVENTS = ['wheel', 'touchmove', 'pointerdown'] as const;
export const MEDIA_FEED_SCROLL_RESTORED_EVENT = 'media-feed-scroll-restored';
export const MEDIA_FEED_PAGE_COMMITTED_EVENT = 'media-feed-page-committed';

type AnchorRequest = {
  routeKey: string
  storageKey: string
  anchorId: string
  scope?: HTMLElement
};
let anchorRequest: AnchorRequest | undefined;

const publishAnchorRequest = (request?: AnchorRequest) => {
  anchorRequest = request;
  window.dispatchEvent(new Event(ANCHOR_REQUEST_EVENT));
};

const subscribeToAnchorRequests = (notify: () => void) => {
  window.addEventListener(ANCHOR_REQUEST_EVENT, notify);
  return () => window.removeEventListener(ANCHOR_REQUEST_EVENT, notify);
};

type SavedScrollPosition = {
  top: number
  anchorId?: string
  anchorOffset?: number
  shuffleSeed?: string
};
const positionWriteListeners = new Map<string, Set<(position: SavedScrollPosition) => void>>();

const getStorageKey = () => {
  if (typeof window === 'undefined') { return undefined; }
  const { pathname, search } = window.location;
  const entryKey = currentHistoryKey();
  return `${STORAGE_PREFIX}${pathname}${search}${entryKey ? '#' + entryKey : ''}`;
};

const parseSavedPosition = (raw: string | null): SavedScrollPosition | undefined => {
  if (!raw) { return undefined; }
  try {
    const parsed = JSON.parse(raw);
    // Older versions stored the pixel offset as a number.
    if (typeof parsed === 'number' && Number.isFinite(parsed)) {
      return { top: Math.max(0, parsed) };
    }
    if (parsed && typeof parsed.top === 'number' && Number.isFinite(parsed.top)) {
      return {
        top: Math.max(0, parsed.top),
        anchorId: typeof parsed.anchorId === 'string'
          ? parsed.anchorId
          : undefined,
        anchorOffset: typeof parsed.anchorOffset === 'number' &&
          Number.isFinite(parsed.anchorOffset)
          ? parsed.anchorOffset
          : undefined,
        shuffleSeed: typeof parsed.shuffleSeed === 'string' ? parsed.shuffleSeed : undefined,
      };
    }
  } catch { /* Ignore damaged or incomplete snapshots. */ }
  return undefined;
};

const readSavedPosition = (key: string) => {
  try { return parseSavedPosition(window.sessionStorage.getItem(key)); } catch {
    return undefined;
  }
};

export const getSavedMediaFeedPosition = (shuffleSeed?: string) => {
  const key = getStorageKey();
  if (!key) { return undefined; }
  const saved = readSavedPosition(key);
  if (shuffleSeed && saved?.shuffleSeed && shuffleSeed !== saved.shuffleSeed) { return undefined; }
  return saved;
};

export const guardMediaHistoryScroll = () => {
  const key = getStorageKey();
  if (!key || history.scrollRestoration !== 'auto') { return; }
  const { pathname, hash } = window.location;
  const detail = Boolean(getPathComponents(pathname).photoId) ||
    /^(?:\/photos\/[^/]+|\/t\/[^/]+\/[^/]+)\/?$/.test(pathname);
  if (!detail) {
    if (hash) { return; }
    const saved = readSavedPosition(key);
    if (!saved || (!saved.anchorId && saved.top === 0)) { return; }
  }

  // popstate runs before the browser reapplies its stored scroll offset.
  // The feed restores its snapshot and a detail page resets to the top.
  history.scrollRestoration = 'manual';
  window.setTimeout(() => {
    if (getStorageKey() === key && history.scrollRestoration === 'manual') {
      history.scrollRestoration = 'auto';
    }
  }, 0);
};

const writePosition = (key: string, position: SavedScrollPosition) => {
  positionWriteListeners.get(key)?.forEach(listener => listener(position));
  try { window.sessionStorage.setItem(key, JSON.stringify(position)); } catch {
    // Session storage can be unavailable in privacy/restricted browser modes.
  }
};

// The grid transforms the visual card wrapper during the entrance
// animation. offsetTop/offsetParent describe the stable layout position and
// therefore keep the saved anchor from drifting when a user clicks mid-entry.
const getLayoutBox = (element: HTMLElement) => {
  // A dormant link may itself be the layout box.
  if (element.matches('[data-media-dormant-link][data-preview-id]')) {
    return getGridCardTile(element) ?? element;
  }
  const containedTile = element.closest<HTMLElement>('.media-grid-defer-paint');
  return containedTile?.parentElement ?? element;
};

const getLayoutTop = (element: HTMLElement) => {
  const tile = getLayoutBox(element);
  const group = tile.parentElement;
  const reserved = group && getDormantGridGroupLayout(group);
  if (group && reserved) {
    const index = Array.prototype.indexOf.call(group.children, tile);
    if (index >= 0) {
      return getUntransformedLayoutTop(group) +
        Math.floor(index / reserved.columns) * reserved.rowPitch;
    }
  }
  return getUntransformedLayoutTop(tile);
};

export const rememberMediaScrollPosition = (
  anchorId?: string,
  anchor?: HTMLElement,
) => {
  if (typeof window === 'undefined') { return; }
  const key = getStorageKey();
  if (!key) { return; }
  const resolvedAnchor = anchor ?? findAnchor(anchorId);
  const anchorOffset = resolvedAnchor
    ? getLayoutTop(resolvedAnchor) - window.scrollY
    : undefined;
  const shuffleSeed = resolvedAnchor?.closest<HTMLElement>('[data-shuffle-feed]')?.dataset.shuffleFeed;
  writePosition(key, {
    top: Math.max(0, Math.round(window.scrollY)),
    ...(anchorId && { anchorId }),
    ...(anchorOffset !== undefined && { anchorOffset }),
    ...(shuffleSeed && { shuffleSeed }),
  });
};

const findAnchor = (anchorId?: string, scope: ParentNode = document) => {
  if (!anchorId) { return undefined; }
  const matches = typeof globalThis.CSS?.escape === 'function'
    ? Array.from(scope.querySelectorAll<HTMLElement>(`[data-media-id="${CSS.escape(anchorId)}"]`))
    : Array.from(scope.querySelectorAll<HTMLElement>('[data-media-id]'))
      .filter(element => element.dataset.mediaId === anchorId);
  return matches.find(element => element.closest('[data-media-smart-preview-card]')) ??
    matches.find(element => element.tagName === 'A') ?? matches[0];
};

export const hasMediaScrollAnchor = (anchorId: string, routeKey: string) => {
  const request = anchorRequest;
  const scope = request?.routeKey === routeKey && request.storageKey === getStorageKey()
    ? request.scope
    : undefined;
  return Boolean(findAnchor(anchorId, scope));
};

export const useMediaFeedRestorationAnchor = (routeKey: string) =>
  useSyncExternalStore(
    subscribeToAnchorRequests,
    () => anchorRequest?.routeKey === routeKey &&
      anchorRequest.storageKey === getStorageKey()
      ? anchorRequest.anchorId
      : undefined,
    () => undefined,
  );

export type MediaViewportAnchor = {
  mediaId: string
  viewportTop: number
};

export const captureMediaViewportAnchor = (groupBounds?: Map<HTMLElement, DOMRect>): MediaViewportAnchor | undefined => {
  const headerBottom = document.querySelector<HTMLElement>('[data-site-header]')
    ?.getBoundingClientRect().bottom ?? 0;
  const candidates = getGridCardsNearViewport(
    '[data-media-smart-preview-card][data-media-id], [data-media-smart-preview-card] [data-media-id]',
    headerBottom,
    window.innerHeight,
    groupBounds,
  );
  let anchor: HTMLElement | undefined;
  let nearest = Infinity;
  for (const element of candidates) {
    const rect = getLayoutBox(element).getBoundingClientRect();
    if (rect.width <= 40 || rect.height <= 40 ||
      rect.bottom <= headerBottom || rect.top >= window.innerHeight) { continue; }
    const distance = Math.abs(rect.top - headerBottom);
    if (distance < nearest || (distance === nearest && anchor &&
      (element.compareDocumentPosition(anchor) & Node.DOCUMENT_POSITION_FOLLOWING))) {
      nearest = distance;
      anchor = element;
    }
  }
  const mediaId = anchor?.dataset.mediaId;
  return anchor && mediaId
    ? { mediaId, viewportTop: getLayoutTop(anchor) - window.scrollY }
    : undefined;
};

export const restoreMediaViewportAnchor = (anchor?: MediaViewportAnchor) => {
  if (!anchor) { return; }
  const element = findAnchor(anchor.mediaId);
  if (!element) { return; }
  // Ignore Framer Motion's temporary FLIP transform and measure the committed
  // grid layout. Otherwise the first animation frame can appear correct and
  // then drift away from the user's card as the transform settles.
  const delta = getLayoutTop(element) - window.scrollY - anchor.viewportTop;
  if (Math.abs(delta) > 0.5) { window.scrollBy({ top: delta, behavior: 'auto' }); }
};

/**
 * Restore a feed by its clicked media card instead of repeatedly chasing a
 * pixel offset while infinite-scroll pages mount. The saved card is a stable
 * layout anchor; once it exists we correct the viewport once and stop. A
 * single initial nudge still wakes the infinite-scroll sentinel when the
 * saved card is below the first page.
 */
export default function useMediaScrollRestoration(
  routeKey?: string,
  resetAtStart = false,
  feedComplete = false,
  committedSearchQuery?: string,
  feedRef?: RefObject<HTMLElement | null>,
  shuffleSeed?: string,
) {
  const pathname = usePathname();
  const [restoredEntry, setRestoredEntry] = useState(false);
  const [historyRevision, setHistoryRevision] = useState(0);
  useEffect(() => {
    if (routeKey === `page-${PATH_GRID_INFERRED}` || routeKey === `page-${PATH_FULL_INFERRED}`) {
      rememberMediaFeedRoute(pathname ?? window.location.pathname);
    }
  }, [pathname, routeKey]);
  // Restore before the browser paints the remounted feed.  useEffect lets the
  // new route render at scrollTop 0 for one frame, which is especially visible
  // when returning from a detail page; the subsequent correction then looks
  // like an unwanted auto-scroll.  The feed is already server-rendered when
  // this hook runs, so the layout effect can restore the stable card anchor
  // synchronously and still retain the observers for delayed infinite rows.
  useMediaLayoutEffect(() => {
    if (typeof window === 'undefined') { return; }
    const committedPathname = pathname ?? window.location.pathname;
    const matchesCommittedRoute = () =>
      window.location.pathname === committedPathname && (
        committedSearchQuery === undefined ||
        getMediaSearchQuery(new URLSearchParams(window.location.search)
          .get('query') ?? undefined) === committedSearchQuery
      );
    ensureLegacyHistoryTracking();
    const key = getStorageKey();
    if (!key) { return; }
    // A popstate URL can change before React replaces the prior search grid.
    // Its DOM must never satisfy or consume the incoming entry's anchor. Keep
    // a history listener while waiting so a rapid Back/Forward can re-arm this
    // effect even when the committed route itself does not change.
    if (!matchesCommittedRoute()) {
      let waiting = true;
      const unsubscribe = subscribeToHistoryEntryChanges(() => {
        if (waiting && matchesCommittedRoute()) {
          setHistoryRevision(revision => revision + 1);
        }
      });
      return () => {
        waiting = false;
        unsubscribe();
      };
    }
    let disposed = false;
    let leftEntry = false;
    const isCurrentEntry = () => !disposed && !leftEntry && key === getStorageKey();

    let saved = readSavedPosition(key);
    const writeFeedPosition = (position: SavedScrollPosition) =>
      writePosition(key, shuffleSeed ? { ...position, shuffleSeed } : position);
    const changedShuffle = Boolean(shuffleSeed && saved?.shuffleSeed && saved.shuffleSeed !== shuffleSeed);
    if (changedShuffle) {
      // A saved card can land anywhere in a fresh order. Its old offset and
      // anchor would otherwise trigger pagination before the new grid paints.
      saved = undefined;
      writeFeedPosition({ top: 0 });
    }
    let latestPosition = saved;
    const recordPosition = (position: SavedScrollPosition) => { latestPosition = position; };
    const positionListeners = positionWriteListeners.get(key) ?? new Set();
    positionListeners.add(recordPosition);
    positionWriteListeners.set(key, positionListeners);
    let restoring = Boolean(saved && (saved.top > 0 || saved.anchorId));
    // Keep returning grids settled for the lifetime of this route, including
    // rows that arrive after the initial scroll correction.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRestoredEntry(restoring);
    if ((resetAtStart || changedShuffle) && !saved?.anchorId && !saved?.top && window.scrollY) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
    let mutationObserver: MutationObserver | undefined;
    let resizeObserver: ResizeObserver | undefined;
    let restoreFrame: number | undefined;
    let resumeFrame: number | undefined;
    let restoreTimeout: ReturnType<typeof setTimeout> | undefined;
    let requestedAnchor: AnchorRequest | undefined;
    let wasPageHidden = false;
    let listeningForRestoreInput = false;
    const root = document.documentElement;
    const feed = feedRef?.current ?? undefined;
    const notifyScrollRestored = () =>
      feed?.dispatchEvent(new Event(MEDIA_FEED_SCROLL_RESTORED_EVENT, { bubbles: true }));
    if (restoring) {
      // Keep the restoration state observable without hiding the document.
      // Hiding the root caused a several-second white flash while an infinite
      // feed mounted the saved card.
      root.dataset.mediaScrollRestoring = 'true';
    }

    const stopRestoring = () => {
      if (!restoring) { return; }
      restoring = false;
      updateRestoreInputListeners();
      if (restoreTimeout !== undefined) {
        clearTimeout(restoreTimeout);
        restoreTimeout = undefined;
      }
      if (restoreFrame !== undefined) {
        window.cancelAnimationFrame(restoreFrame);
        restoreFrame = undefined;
      }
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
      if (requestedAnchor && anchorRequest === requestedAnchor) {
        publishAnchorRequest();
      }
      delete root.dataset.mediaScrollRestoring;
    };

    const restore = () => {
      if (!isCurrentEntry() || !restoring || !saved) { return; }
      const anchor = findAnchor(saved.anchorId, feed);
      if (anchor) {
        const offset = saved.anchorOffset ?? 0;
        // Use the same transform-independent layout coordinate captured at
        // click time. Reading getBoundingClientRect here while the grid
        // entrance is still moving would stop restoration at a transient
        // position and then visibly drift when Framer settles.
        const target = Math.max(0, Math.round(getLayoutTop(anchor) - offset));
        if (Math.abs(window.scrollY - target) > 2) {
          window.scrollTo({ top: target, behavior: 'auto' });
        }
        // Consume the one-shot card anchor after the exact layout position is
        // restored. Normal scrolling must write a numeric position again,
        // rather than repeatedly trying to find an old card on later visits.
        writeFeedPosition({ top: target });
        stopRestoring();
        notifyScrollRestored();
        return;
      }

      // The old pixel position can be far above the sentinel on a taller
      // layout. Ask the matching feed to advance until the card mounts.
      if (routeKey && saved.anchorId && !feedComplete && !requestedAnchor) {
        requestedAnchor = { routeKey, storageKey: key, anchorId: saved.anchorId, scope: feed };
        publishAnchorRequest(requestedAnchor);
      }
      const maxScroll = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight,
      );
      const target = Math.min(saved.top, maxScroll);
      const shouldMove = Math.abs(window.scrollY - target) > 2;
      if (shouldMove) {
        window.scrollTo({ top: target, behavior: 'auto' });
      }
      const reachedSavedOffset = !saved.anchorId && maxScroll >= saved.top - 2;
      if (reachedSavedOffset) { stopRestoring(); }
      // Native Back may already be at the saved offset. A newly mounted grid
      // still needs to activate rows there before it paints dormant cards.
      if (shouldMove || reachedSavedOffset) { notifyScrollRestored(); }
    };

    const scheduleRestore = () => {
      if (!restoring || restoreFrame !== undefined) { return; }
      restoreFrame = window.requestAnimationFrame(() => {
        restoreFrame = undefined;
        restore();
      });
    };

    const settleAtReachablePosition = () => {
      if (!isCurrentEntry() || !restoring || !saved) { return; }
      // The requested card may have been deleted or excluded from this feed.
      // Keep as much of the saved position as the now-complete layout allows,
      // then release the restored-grid animation state.
      const maxScroll = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight,
      );
      const target = Math.min(saved.top, maxScroll);
      if (Math.abs(window.scrollY - target) > 2) {
        window.scrollTo({ top: target, behavior: 'auto' });
      }
      writeFeedPosition({ top: target });
      stopRestoring();
      notifyScrollRestored();
    };

    const isCurrentFeedEvent = (event: Event) => {
      if (!restoring || !isCurrentEntry()) { return false; }
      const detail = (event as CustomEvent<{
        cacheKey?: string
        href?: string
      }>).detail;
      return detail?.href === window.location.href && (!routeKey || detail.cacheKey === routeKey);
    };

    const scheduleRestoreTimeout = () => {
      clearTimeout(restoreTimeout);
      restoreTimeout = setTimeout(() => {
        restore();
        settleAtReachablePosition();
      }, RESTORE_INACTIVITY_MS);
    };

    const onFeedPageCommitted = (event: Event) => {
      if (!isCurrentFeedEvent(event)) { return; }
      // A deep restore can outlast the timeout while pages keep arriving.
      // Count committed pages even when deduplication leaves no new tiles.
      scheduleRestoreTimeout();
      scheduleRestore();
    };

    const onFeedExhausted = (event: Event) => {
      if (!isCurrentFeedEvent(event)) { return; }
      restore();
      settleAtReachablePosition();
    };

    const scrollSaveInterval = 150;
    let lastScrollSave = -Infinity;
    let pendingScrollTop: number | undefined;
    let scrollSaveTimer: ReturnType<typeof setTimeout> | undefined;
    let scrollSaveIdle: number | undefined;
    const flushScrollPosition = () => {
      clearTimeout(scrollSaveTimer);
      scrollSaveTimer = undefined;
      if (scrollSaveIdle !== undefined) {
        window.cancelIdleCallback(scrollSaveIdle);
        scrollSaveIdle = undefined;
      }
      if (pendingScrollTop === undefined) { return; }
      const top = pendingScrollTop;
      pendingScrollTop = undefined;
      lastScrollSave = performance.now();
      // A card click can record its precise anchor while a scroll write is
      // pending. Observe that write without reading and parsing storage on
      // every scroll flush.
      if (latestPosition?.anchorId || latestPosition?.top === top) { return; }
      writeFeedPosition({ top });
    };
    const onScroll = () => {
      // Browser history and Next navigation can both dispatch scroll events.
      // Neither proves the user moved away from the saved card; keep waiting
      // for its grid row until a real input event cancels restoration.
      if (restoring || wasPageHidden || document.hidden || !isCurrentEntry()) { return; }
      pendingScrollTop = Math.max(0, Math.round(window.scrollY));
      if (scrollSaveTimer !== undefined || scrollSaveIdle !== undefined) { return; }
      const delay = Math.max(0, scrollSaveInterval - (performance.now() - lastScrollSave));
      // Storage writes are synchronous. Give rendering priority during a
      // scroll burst, with a deadline and a synchronous flush on exit.
      scrollSaveTimer = setTimeout(() => {
        scrollSaveTimer = undefined;
        if (typeof window.requestIdleCallback === 'function' && typeof window.cancelIdleCallback === 'function') {
          scrollSaveIdle = window.requestIdleCallback(() => {
            scrollSaveIdle = undefined;
            flushScrollPosition();
          }, { timeout: 350 });
        } else {
          flushScrollPosition();
        }
      }, delay);
    };
    const cancelResumeFrame = () => {
      if (resumeFrame === undefined) { return; }
      window.cancelAnimationFrame(resumeFrame);
      resumeFrame = undefined;
    };
    const cancelForUserInput = () => {
      if (!isCurrentEntry() || document.hidden) { return; }
      if (wasPageHidden) {
        wasPageHidden = false;
        cancelResumeFrame();
        updateRestoreInputListeners();
      }
      if (!restoring) { return; }
      writeFeedPosition({ top: Math.max(0, Math.round(window.scrollY)) });
      stopRestoring();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' ']
        .includes(event.key)) { cancelForUserInput(); }
    };
    function updateRestoreInputListeners() {
      const shouldListen = !disposed && !leftEntry && (restoring || wasPageHidden);
      if (shouldListen === listeningForRestoreInput) { return; }
      listeningForRestoreInput = shouldListen;
      // Ordinary scrolling saves position through onScroll. Input listeners
      // only interrupt a restoration the browser or feed is about to apply.
      if (shouldListen) {
        RESTORE_POINTER_EVENTS.forEach(event => {
          window.addEventListener(event, cancelForUserInput, { passive: true });
        });
        window.addEventListener('keydown', onKeyDown);
      } else {
        RESTORE_POINTER_EVENTS.forEach(event => {
          window.removeEventListener(event, cancelForUserInput);
        });
        window.removeEventListener('keydown', onKeyDown);
      }
    }
    const onPageHide = () => {
      if (!isCurrentEntry()) { return; }
      cancelResumeFrame();
      // visibilitychange and pagehide can belong to the same freeze. Keep
      // the first position if the browser resets scroll before the second.
      if (wasPageHidden) { return; }
      wasPageHidden = true;
      updateRestoreInputListeners();
      flushScrollPosition();
      // A media click records the precise anchor immediately before the
      // route starts unloading. Do not overwrite that richer record with a
      // pagehide callback that still has the previous hook snapshot.
      let latest: SavedScrollPosition | undefined;
      try {
        latest = parseSavedPosition(window.sessionStorage.getItem(key));
      } catch { /* continue with the in-memory position */ }
      if (latest?.anchorId) { return; }
      writeFeedPosition({ top: Math.max(0, Math.round(window.scrollY)) });
    };

    const restoreAfterPageShow = () => {
      if (!isCurrentEntry() || !wasPageHidden || document.hidden) { return; }
      cancelResumeFrame();
      wasPageHidden = false;
      updateRestoreInputListeners();
      let latest: SavedScrollPosition | undefined;
      try {
        latest = parseSavedPosition(window.sessionStorage.getItem(key));
      } catch { return; }
      if (!latest || latest.top <= 0) { return; }
      const anchor = findAnchor(latest.anchorId, feed);
      const target = anchor
        ? Math.max(0, Math.round(getLayoutTop(anchor) -
          (latest.anchorOffset ?? 0)))
        : latest.top;
      if (Math.abs(window.scrollY - target) <= 2) { return; }
      // Mobile browsers may reset scrollY while restoring a frozen document.
      // Reapply the already-saved position once; do not refresh or remount
      // the route and do not alter the detail-page back-navigation flow.
      window.scrollTo({ top: target, behavior: 'auto' });
      notifyScrollRestored();
    };

    const onVisibilityChange = () => {
      if (!isCurrentEntry()) { return; }
      if (document.hidden) { onPageHide(); }
      else if (wasPageHidden && resumeFrame === undefined) {
        resumeFrame = window.requestAnimationFrame(() => {
          resumeFrame = undefined;
          restoreAfterPageShow();
        });
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', onPageHide, { passive: true });
    window.addEventListener('pageshow', restoreAfterPageShow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener(MEDIA_FEED_PAGE_COMMITTED_EVENT, onFeedPageCommitted);
    window.addEventListener('media-feed-exhausted', onFeedExhausted);
    const unsubscribe = subscribeToHistoryEntryChanges(() => {
      if (key !== getStorageKey()) {
        flushScrollPosition();
        cancelResumeFrame();
        leftEntry = true;
        stopRestoring();
        updateRestoreInputListeners();
      }
      // Rapid Back and Forward may return before the intervening grid renders.
      if (leftEntry && matchesCommittedRoute()) {
        setHistoryRevision(revision => revision + 1);
      }
    });
    if (restoring) {
      // Correct the already-rendered server page synchronously whenever the
      // anchor is present, then keep observers only for pages that need more
      // infinite-scroll content.
      restore();
      if (restoring && feedComplete) {
        settleAtReachablePosition();
      } else if (restoring) {
        updateRestoreInputListeners();
        // A grid commit can trigger both observers and many DOM mutations.
        // Read the committed layout at most once per frame while we wait.
        if (typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver(scheduleRestore);
          resizeObserver.observe(saved?.anchorId && feed ? feed : root);
        }
        if (typeof MutationObserver !== 'undefined') {
          const anchorId = saved?.anchorId;
          mutationObserver = new MutationObserver(records => {
            if (!resizeObserver || !anchorId) {
              scheduleRestore();
              return;
            }
            // ResizeObserver handles changes to the available scroll height.
            // Only a newly mounted anchor needs another lookup at the same
            // height. Image and preview mounts are common while pages load.
            for (const { addedNodes } of records) {
              for (const node of addedNodes) {
                if (node instanceof HTMLElement && (node.dataset.mediaId === anchorId ||
                    (node.childElementCount > 0 && findAnchor(anchorId, node)))) {
                  scheduleRestore();
                  return;
                }
              }
            }
          });
          mutationObserver.observe(feed ?? document.body, { childList: true, subtree: true });
        }
        scheduleRestore();
        // A request can fail permanently or a feed can be interrupted before
        // its terminal event. Never leave restored cards frozen indefinitely.
        scheduleRestoreTimeout();
      }
    }

    return () => {
      disposed = true;
      cancelResumeFrame();
      flushScrollPosition();
      positionListeners.delete(recordPosition);
      if (!positionListeners.size) { positionWriteListeners.delete(key); }
      window.removeEventListener('scroll', onScroll);
      updateRestoreInputListeners();
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', restoreAfterPageShow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener(MEDIA_FEED_PAGE_COMMITTED_EVENT, onFeedPageCommitted);
      window.removeEventListener('media-feed-exhausted', onFeedExhausted);
      unsubscribe();
      stopRestoring();
    };
  }, [
    pathname, routeKey, resetAtStart, feedComplete, committedSearchQuery,
    historyRevision, feedRef, shuffleSeed,
  ]);

  return restoredEntry;
}

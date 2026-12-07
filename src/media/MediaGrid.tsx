'use client';

import { Media, altTextForMedia } from '.';
import { MediaSetCategory } from '../category';
import MediaMedium from './MediaMedium';
import { clsx } from 'clsx/lite';
import { GRID_ASPECT_RATIO } from '@/app/config';
import { useAppMediaState, type AppStateContextType } from '@/app/AppState';
import SelectTileOverlay from '@/components/SelectTileOverlay';
import { CSSProperties, memo, ReactNode, startTransition, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync, preconnect } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { getMediaPathParts, formatMediaPath, type MediaPathParts } from '@/app/path';
import { GRID_GAP_CLASSNAME } from '@/components';
import { useSelectMediaState } from '@/admin/select/SelectMediaState';
import { DATA_KEY_MEDIA_GRID } from '@/admin/select/SelectMediaProvider';
import {
  getSmartPreviewIds,
  shouldAutoplayGridPreview,
  shouldPreloadGridPreview,
  shouldSuspendDetailSmartPreviews,
} from './smart-preview-rows';
import { useDetailPreviewSuspended } from './detail-video-playback';
import { useIdleGridPreviewsAllowed } from './video-preview-lifecycle';
import { GridFavoriteIndicator } from './PersonalFavoriteButton';
import { usePersonalFavoriteIds } from '@/auth/usePersonalFavorite';
import type { SortBy } from './sort';
import { MEDIA_ENTRANCE_STAGGER_DELAY } from './media-entrance-animation';
import { drivePosterOrigin, isGeneratedDrivePoster } from './media-poster-delivery';
import { getFeedSortByFromPath } from './sort/path';
import {
  MEDIA_FEED_SCROLL_RESTORED_EVENT, rememberMediaScrollPosition,
} from './useMediaScrollRestoration';
import { getUntransformedLayoutTop } from './grid-mode-transition';
import {
  getDormantGridGroupLayout, getGridCardTile, getGridLayoutGroups,
  GRID_LAYOUT_GROUP_SIZE,
} from './grid-layout-groups';
import {
  announceMediaNavigationStart, DETAIL_NAVIGATION_GRACE_MS, DETAIL_NAVIGATION_START_EVENT,
} from './detail-navigation-status';

const WIDE_GRID_ASPECT_RATIO = 16 / 9;
const INITIAL_GRID_IMAGE_COUNT = 8;
const INITIAL_FEED_IMAGE_COUNT = 12;
const CRITICAL_GRID_POSTER_COUNT = 4;
const FIRST_GRID_BATCH_SIZE = 48;
const GRID_WINDOW_THRESHOLD = 72;
// Smaller batches limit how many interactive cards mount at once. The
// activation margin leaves room for poster and preview observers farther down.
const GRID_RENDER_BATCH_SIZE = 24;
const GRID_BATCHES_PER_LAYOUT_GROUP = GRID_LAYOUT_GROUP_SIZE / GRID_RENDER_BATCH_SIZE;
const GRID_LINK_GROUPS_PER_FRAME = 4;
const GRID_MEDIA_BAND_MARGIN = 2600;
// Leave at least 2400px for the preview observers even between layout checks.
const GRID_SCROLL_MEASUREMENT_STEP_PX = 192;
const INITIAL_MEDIA_BAND = {
  first: 0,
  last: Math.ceil(FIRST_GRID_BATCH_SIZE / GRID_RENDER_BATCH_SIZE) - 1,
};
const TILE_CLASS_NAME = 'flex relative overflow-hidden group';
const SMART_PREVIEW_ACTIVATION_EVENT = 'media-grid-smart-preview-activation';
const EMPTY_PREVIEW_IDS = new Set<string>();
type PreviewPoint = { x: number, y: number };
type PreviewPosition = { id: string, index: number };

const findPreviewCardAtPoint = (x: number, y: number) => {
  const hit = (left: number, top: number) => document.elementFromPoint(left, top)
    ?.closest<HTMLElement>('[data-preview-id]');
  return hit(x, y) ?? hit(x, y + 12) ?? hit(x, y - 12) ??
    hit(x + 12, y) ?? hit(x - 12, y);
};

type SmartPreviewActivationDetail = {
  activeIds: string[]
  positions?: PreviewPosition[]
  origin?: HTMLElement
  isTouchSelection?: boolean
}

const getPreviewPosition = (card: HTMLElement): PreviewPosition | undefined => {
  const tile = getGridCardTile(card);
  const group = tile?.parentElement;
  const id = card.dataset.previewId;
  if (!tile || !group || !id) { return; }
  const localIndex = Array.prototype.indexOf.call(group.children, tile) as number;
  const groupOffset = Number(group.dataset.mediaGridLayoutGroup ?? 0) * GRID_LAYOUT_GROUP_SIZE;
  return localIndex < 0 ? undefined : { id, index: groupOffset + localIndex };
};

const getCurrentPreviewIndex = (position: PreviewPosition, photos: Media[]) =>
  photos[position.index]?.id === position.id
    ? position.index
    : photos.findLastIndex(photo => photo.id === position.id);

const getDocumentLayoutTop = (card: HTMLElement) =>
  getUntransformedLayoutTop(getGridCardTile(card));

const getNearbyRowCards = (card: HTMLElement, includeAdjacentRows: boolean) => {
  const wrapper = getGridCardTile(card);
  const cards = [card];
  if (!wrapper) { return cards; }
  const activeTop = getDocumentLayoutTop(card);
  for (const direction of ['previousElementSibling', 'nextElementSibling'] as const) {
    const adjacentTile = (tile: Element) => {
      const sibling = tile[direction];
      if (sibling || !tile.parentElement?.hasAttribute('data-media-grid-layout-group')) { return sibling; }
      const group = tile.parentElement[direction];
      return direction === 'previousElementSibling' ? group?.lastElementChild : group?.firstElementChild;
    };
    let adjacentTop: number | undefined;
    for (let sibling = adjacentTile(wrapper); sibling; sibling = adjacentTile(sibling)) {
      const item = sibling.hasAttribute('data-preview-id') ? sibling : sibling.firstElementChild;
      if (!(item instanceof HTMLElement) || !item.dataset.previewId) { break; }
      const top = getDocumentLayoutTop(item);
      if (top !== activeTop) {
        if (!includeAdjacentRows) { break; }
        adjacentTop ??= top;
        if (top !== adjacentTop) { break; }
      }
      cards.push(item);
    }
  }
  return cards;
};

type GridTileMediaRenderer = (
  photo: Media,
  index: number,
  categories: MediaSetCategory,
  isSmartSelected: boolean,
  isTouchSelected: boolean,
  isFocused: boolean,
  linkClassName: string,
  isSelectedCard: boolean,
) => ReactNode;

type GridTileRenderer = (
  photo: Media,
  index: number,
  categories: MediaSetCategory,
  isSmartSelected: boolean,
  isTouchSelected: boolean,
  isFocused: boolean,
  isFavorite: boolean,
  pathParts: MediaPathParts,
  renderMedia?: GridTileMediaRenderer,
) => ReactNode;

const sameCategories = (previous: MediaSetCategory, next: MediaSetCategory) => {
  const keys = Object.keys(previous) as (keyof MediaSetCategory)[];
  return keys.length === Object.keys(next).length &&
    keys.every(key => previous[key] === next[key]);
};

// A new account snapshot can leave the badges in an entire group unchanged.
const sameFavoriteCards = (
  photos: Media[], previous: ReadonlySet<string>, next: ReadonlySet<string>,
) => previous === next ||
  photos.every(({ id }) => previous.has(id) === next.has(id));

const samePathParts = (previous: MediaPathParts, next: MediaPathParts) =>
  previous.prefix === next.prefix && previous.suffix === next.suffix &&
  previous.privateSuffix === next.privateSuffix;

const sliceTileBatches = (photos: Media[]) => Array.from(
  { length: Math.ceil(photos.length / GRID_RENDER_BATCH_SIZE) },
  (_, index) => photos.slice(index * GRID_RENDER_BATCH_SIZE, (index + 1) * GRID_RENDER_BATCH_SIZE),
);

const GridTileBatch = memo(function GridTileBatch({
  photos,
  offset,
  categories,
  favorites,
  pathParts,
  renderTile,
  smartPreviewIds,
  isTouchSelection,
  focusedPreviewId,
  renderMedia,
}: {
  photos: Media[]
  offset: number
  categories: MediaSetCategory
  favorites: ReadonlySet<string>
  pathParts: MediaPathParts
  renderTile: GridTileRenderer
  smartPreviewIds: Set<string>
  isTouchSelection: boolean
  focusedPreviewId?: string
  renderMedia?: GridTileMediaRenderer
}) {
  return photos.map((photo, index) => {
    const isSelected = smartPreviewIds.has(photo.id);
    return renderTile(
      photo, offset + index, categories, isSelected,
      isTouchSelection && isSelected, focusedPreviewId === photo.id,
      favorites.has(photo.id),
      pathParts,
      renderMedia,
    );
  });
}, (previous, next) => {
  if (previous.renderTile !== next.renderTile || previous.offset !== next.offset ||
      previous.photos.length !== next.photos.length ||
      previous.renderMedia !== next.renderMedia ||
      previous.focusedPreviewId !== next.focusedPreviewId ||
      previous.smartPreviewIds.size !== next.smartPreviewIds.size ||
      (previous.smartPreviewIds.size > 0 &&
        previous.isTouchSelection !== next.isTouchSelection)) { return false; }
  return sameCategories(previous.categories, next.categories) &&
    samePathParts(previous.pathParts, next.pathParts) &&
    (previous.photos === next.photos ||
      previous.photos.every((photo, index) => photo === next.photos[index])) &&
    sameFavoriteCards(next.photos, previous.favorites, next.favorites) &&
    (previous.smartPreviewIds === next.smartPreviewIds ||
      [...previous.smartPreviewIds].every(id => next.smartPreviewIds.has(id)));
});

const GridLayoutGroup = memo(function GridLayoutGroup({
  photos,
  start,
  firstActiveBatch,
  lastActiveBatch,
  showLinks,
  className,
  categories,
  favorites,
  pathParts,
  renderBatch,
}: {
  photos: Media[]
  start: number
  firstActiveBatch: number
  lastActiveBatch: number
  showLinks: boolean
  className: string
  renderBatch: (
    batch: Media[], index: number, categories: MediaSetCategory, inMediaBand: boolean,
    favorites: ReadonlySet<string>,
    pathParts: MediaPathParts,
  ) => ReactNode
  renderTile: GridTileRenderer
  categories: MediaSetCategory
  favorites: ReadonlySet<string>
  pathParts: MediaPathParts
}) {
  const batches = useMemo(() => sliceTileBatches(photos), [photos]);
  const dormant = lastActiveBatch < firstActiveBatch;
  return <div data-media-grid-layout-group={start / GRID_BATCHES_PER_LAYOUT_GROUP}
    data-media-grid-complete-group={photos.length === GRID_LAYOUT_GROUP_SIZE || undefined}
    className={clsx(className, 'relative', dormant && 'media-grid-dormant-group')}>
    {showLinks && batches.map((batch, index) => renderBatch(
      batch, start + index, categories, index >= firstActiveBatch && index <= lastActiveBatch,
      favorites, pathParts,
    ))}
  </div>;
}, (previous, next) => {
  if (previous.firstActiveBatch !== next.firstActiveBatch ||
      previous.lastActiveBatch !== next.lastActiveBatch || previous.start !== next.start ||
      previous.showLinks !== next.showLinks ||
      previous.className !== next.className || previous.renderTile !== next.renderTile ||
      (next.lastActiveBatch >= next.firstActiveBatch && previous.renderBatch !== next.renderBatch) ||
      !sameFavoriteCards(next.photos, previous.favorites, next.favorites) ||
      !samePathParts(previous.pathParts, next.pathParts) ||
      !sameCategories(previous.categories, next.categories)) { return false; }
  if (previous.photos === next.photos) { return true; }

  // Pagination creates a new feed array. A group can keep its old
  // tiles as long as the cards in its own range still match.
  return previous.photos.length === next.photos.length &&
    previous.photos.every((photo, index) => photo === next.photos[index]);
});

function useRestoredGridLinks(
  groupCount: number, initialViewportCardIndex: number | undefined,
  firstActiveGroup: number, lastActiveGroup: number,
) {
  const [renderedPrefix, setRenderedPrefix] = useState(() => (
    initialViewportCardIndex !== undefined && groupCount >= GRID_LINK_GROUPS_PER_FRAME * 2 &&
    typeof CSS !== 'undefined' && CSS.supports?.('content-visibility', 'auto') &&
    CSS.supports('width', '1cqi') ? 0 : Infinity
  ));
  const [visitedGroups, setVisitedGroups] = useState(() => {
    const groups = new Set<number>();
    // The active group is rendered by default. Record it from the first
    // render so mounting a deep return doesn't need a second render pass.
    for (let group = Math.max(firstActiveGroup, renderedPrefix); group <= lastActiveGroup; group++) {
      groups.add(group);
    }
    return groups;
  });
  const isRevealing = renderedPrefix < groupCount;

  if (isRevealing) {
    // Keep links that were already usable when the user moves the viewport.
    let next = visitedGroups;
    for (let group = Math.max(firstActiveGroup, renderedPrefix); group <= lastActiveGroup; group++) {
      if (next.has(group)) { continue; }
      if (next === visitedGroups) { next = new Set(visitedGroups); }
      next.add(group);
    }
    if (next !== visitedGroups) { setVisitedGroups(next); }
  }

  useEffect(() => {
    if (!isRevealing) { return; }
    let timer: number | undefined;
    // Let the browser paint the restored viewport before rendering more links.
    const frame = window.requestAnimationFrame(() => {
      timer = window.setTimeout(() => startTransition(() => {
        setRenderedPrefix(current => current + GRID_LINK_GROUPS_PER_FRAME >= groupCount
          ? Infinity : current + GRID_LINK_GROUPS_PER_FRAME);
      }), 0);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [groupCount, isRevealing, renderedPrefix]);

  useLayoutEffect(() => {
    if (!isRevealing) { return; }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab' ||
          ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f')) {
        flushSync(() => setRenderedPrefix(Infinity));
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isRevealing]);

  return { renderedPrefix, visitedGroups };
}

// The fixed-size outer tiles keep their DOM geometry and links. Only the
// batches near the viewport need to observe individual posters/decoders.
function useNearbyGridBatches(
  tileCount: number,
  aspectRatio: number | undefined,
  columnsClass: string,
  groupFixedTiles: boolean,
  initialViewportCardIndex?: number,
  onViewportRestored?: () => void,
) {
  const ref = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState(() => {
    const batch = Math.floor((initialViewportCardIndex ?? 0) / GRID_RENDER_BATCH_SIZE);
    return batch > INITIAL_MEDIA_BAND.last ? { first: batch, last: batch } : INITIAL_MEDIA_BAND;
  });
  const lastMeasuredRange = useRef(range);
  const committedRange = useRef(range);
  const restoredViewportPending = useRef(false);
  const committedTileCount = useRef(tileCount);
  const scheduleMeasurement = useRef<(() => void) | undefined>(undefined);
  const windowMedia = Boolean(aspectRatio) && tileCount > GRID_WINDOW_THRESHOLD;

  useLayoutEffect(() => {
    committedTileCount.current = tileCount;
    scheduleMeasurement.current?.();
  }, [tileCount]);

  useLayoutEffect(() => {
    committedRange.current = range;
    if (restoredViewportPending.current) {
      restoredViewportPending.current = false;
      onViewportRestored?.();
    }
  }, [onViewportRestored, range]);

  useLayoutEffect(() => {
    const grid = ref.current;
    if (!windowMedia || !grid) { return; }
    let frame: number | undefined;
    let restorePaintFrame: number | undefined;
    let measuredScrollTop: number | undefined;
    let measuredTileCount = 0;
    let measuredWidth = -1;
    let measuredViewportWidth = -1;
    let measuredHeight = -1;
    const bounds = new Map<number, { top: number, bottom: number }>();
    const update = (margin = GRID_MEDIA_BAND_MARGIN) => {
      frame = undefined;
      measuredScrollTop = window.scrollY;
      const tileCount = committedTileCount.current;
      const batchCount = Math.ceil(tileCount / GRID_RENDER_BATCH_SIZE);
      const viewportWidth = window.innerWidth;
      const { top: gridTop, width, height } = grid.getBoundingClientRect();
      if (width <= 0 && grid.querySelector('[data-media-grid-complete-group]:empty')) { return; }
      if (width !== measuredWidth || viewportWidth !== measuredViewportWidth || tileCount < measuredTileCount ||
          (tileCount === measuredTileCount && height !== measuredHeight) ||
          (!groupFixedTiles && tileCount !== measuredTileCount)) {
        bounds.clear();
      } else if (tileCount > measuredTileCount && measuredTileCount % GRID_RENDER_BATCH_SIZE) {
        // Appending fixed-ratio cards can extend the last partial batch.
        // Earlier batches end on a row boundary at every grid breakpoint.
        bounds.delete(Math.floor(measuredTileCount / GRID_RENDER_BATCH_SIZE));
      }
      measuredTileCount = tileCount;
      measuredWidth = width;
      measuredViewportWidth = viewportWidth;
      measuredHeight = height;
      let gridLayoutTop: number | undefined;
      const groupGeometry = new Map<HTMLElement, ReturnType<typeof getDormantGridGroupLayout>>();
      const getReservedGroupGeometry = (group: HTMLElement) => {
        // Reading a skipped tile's offsets forces the browser to lay out its
        // contents. The group's own box is sufficient for fixed-height rows.
        if (!groupGeometry.has(group)) {
          groupGeometry.set(group, getDormantGridGroupLayout(group));
        }
        return groupGeometry.get(group);
      };
      // Measure only the batches tested by the boundary searches. Reading
      // every batch on Back or after an append forces layout across the feed.
      const getBounds = (batch: number) => {
        const measured = bounds.get(batch);
        if (measured) { return measured; }
        const start = batch * GRID_RENDER_BATCH_SIZE;
        const end = Math.min(tileCount, start + GRID_RENDER_BATCH_SIZE) - 1;
        const group = groupFixedTiles
          ? grid.children[Math.floor(start / GRID_LAYOUT_GROUP_SIZE)] as HTMLElement
          : undefined;
        const groupOffset = group ? start - start % GRID_LAYOUT_GROUP_SIZE : 0;
        const geometry = group?.matches('.media-grid-dormant-group[data-media-grid-complete-group]')
          ? getReservedGroupGeometry(group) : undefined;
        if (geometry) {
          const { rect, columns, rowPitch, gap } = geometry;
          const top = rect.top - gridTop;
          const current = {
            top: top + Math.floor((start - groupOffset) / columns) * rowPitch,
            bottom: top + (Math.floor((end - groupOffset) / columns) + 1) * rowPitch - gap,
          };
          bounds.set(batch, current);
          return current;
        }
        const tiles = group?.children ?? grid.children;
        const firstTile = tiles[start - groupOffset] as HTMLElement;
        const lastTile = tiles[end - groupOffset] as HTMLElement;
        if (group && (!firstTile || !lastTile)) {
          const rect = group.getBoundingClientRect();
          return { top: rect.top - gridTop, bottom: rect.bottom - gridTop };
        }
        // Tile transforms can change without resizing the grid. Cache layout
        // offsets so the preload band stays valid after an entrance settles.
        gridLayoutTop ??= getUntransformedLayoutTop(grid);
        const current = {
          top: getUntransformedLayoutTop(firstTile) - gridLayoutTop,
          bottom: getUntransformedLayoutTop(lastTile) + lastTile.offsetHeight - gridLayoutTop,
        };
        bounds.set(batch, current);
        return current;
      };
      const findBoundary = (predicate: (batch: number) => boolean) => {
        let low = 0;
        let high = batchCount;
        while (low < high) {
          const mid = Math.floor((low + high) / 2);
          if (predicate(mid)) { high = mid; }
          else { low = mid + 1; }
        }
        return low;
      };
      const first = findBoundary(batch =>
        getBounds(batch).bottom + gridTop >= -margin,
      );
      const last = findBoundary(batch => (
        getBounds(batch).top + gridTop > window.innerHeight + margin
      )) - 1;
      const previous = lastMeasuredRange.current;
      if (previous.first !== first || previous.last !== last) {
        const next = { first, last };
        lastMeasuredRange.current = next;
        setRange(next);
      }
    };
    const schedule = () => {
      if (restorePaintFrame === undefined) {
        frame ??= window.requestAnimationFrame(() => update());
      }
    };
    const onScroll = (event: Event) => {
      if (event.target instanceof Element) {
        // The grid can live inside a scrolling container. Its position can
        // change independently of window.scrollY, unlike a sibling sidebar.
        if (event.target.contains(grid)) { schedule(); }
        return;
      }
      if (measuredScrollTop === undefined ||
          Math.abs(window.scrollY - measuredScrollTop) >= GRID_SCROLL_MEASUREMENT_STEP_PX) {
        schedule();
      }
    };
    const onRestoredScroll = (event: Event) => {
      if (!(event.target instanceof Element) || !event.target.contains(grid)) { return; }
      if (frame !== undefined) { window.cancelAnimationFrame(frame); }
      // Back restores the saved tile from a layout effect when it already
      // exists. Bring visible rows into the same commit, then warm the larger
      // band after the browser has an opportunity to paint the viewport.
      update(0);
      if (restorePaintFrame !== undefined) { window.cancelAnimationFrame(restorePaintFrame); }
      restorePaintFrame = window.requestAnimationFrame(() => {
        restorePaintFrame = undefined;
        schedule();
      });
      if (committedRange.current === lastMeasuredRange.current) {
        onViewportRestored?.();
      } else {
        restoredViewportPending.current = true;
      }
    };
    scheduleMeasurement.current = schedule;
    schedule();
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    // Browser chrome changes the visible band without moving grid rows.
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener(MEDIA_FEED_SCROLL_RESTORED_EVENT, onRestoredScroll);
    const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule);
    resize?.observe(grid);
    return () => {
      scheduleMeasurement.current = undefined;
      if (frame !== undefined) { window.cancelAnimationFrame(frame); }
      if (restorePaintFrame !== undefined) { window.cancelAnimationFrame(restorePaintFrame); }
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', schedule);
      window.removeEventListener(MEDIA_FEED_SCROLL_RESTORED_EVENT, onRestoredScroll);
      resize?.disconnect();
    };
  }, [aspectRatio, columnsClass, groupFixedTiles, onViewportRestored, windowMedia]);

  return { ref, range };
}

type MediaGridProps = {
  photos: Media[]
  photoLayoutGroups?: Media[][]
  initialViewportCardIndex?: number
  selectedMedia?: Media
  sortBy?: SortBy
  shuffleSeed?: string
  query?: string
  prioritizeInitialMedia?: boolean
  prioritizeInitialPosters?: boolean
  initialPosterCount?: number
  pacePosterRequests?: boolean
  nativeLazyPosters?: boolean
  navigationScope?: string
  className?: string
  classNameMedia?: string
  animate?: boolean
  additionalTile?: ReactNode
  small?: boolean
  fixedSquareLayout?: boolean
  selectable?: boolean
  autoplaySmartPreviews?: boolean
  mainPlaybackMediaId?: string
  mountPreviewsOnlyWhenVisible?: boolean
  previewPreloadAheadPx?: number
  preloadVideoAfterPoster?: boolean
  prefetchInitialMediaLinks?: boolean
  sequenceVideoPreviewStartup?: boolean
  enableVideoPreviews?: boolean
  onMediaNavigate?: () => void
  animateOnFirstLoadOnly?: boolean
} & MediaSetCategory;

export default function MediaGrid({
  animate = true, animateOnFirstLoadOnly, navigationScope, onMediaNavigate,
  enableVideoPreviews = true, fixedSquareLayout = false, ...props
}: MediaGridProps) {
  const {
    hasLoadedWithAnimations,
    isGridHighDensity,
    isWideGrid,
    videoPreviewMode = 'smart',
  } = useAppMediaState();
  const { data: favoriteIds, isUserSignedIn } = usePersonalFavoriteIds();
  const scope = props.mainPlaybackMediaId ?? navigationScope;
  // A return to the same scope can happen before its old pause would expire.
  const navigation = useMemo(() => ({ scope }), [scope]);
  const [leaving, setLeaving] = useState<typeof navigation>();
  useEffect(() => {
    if (!navigation.scope) { return; }
    let resumeTimer: number | undefined;
    const onNavigationStart = () => {
      setLeaving(navigation);
      window.clearTimeout(resumeTimer);
      resumeTimer = window.setTimeout(() => setLeaving(undefined), DETAIL_NAVIGATION_GRACE_MS);
    };
    window.addEventListener(DETAIL_NAVIGATION_START_EVENT, onNavigationStart);
    return () => {
      window.removeEventListener(DETAIL_NAVIGATION_START_EVENT, onNavigationStart);
      window.clearTimeout(resumeTimer);
    };
  }, [navigation]);
  const navigate = useCallback(() => {
    if (scope) { announceMediaNavigationStart(); }
    onMediaNavigate?.();
  }, [onMediaNavigate, scope]);
  const isLeaving = leaving === navigation;
  return <MediaGridContent
    {...props}
    onMediaNavigate={scope || onMediaNavigate ? navigate : undefined}
    enableVideoPreviews={enableVideoPreviews && !isLeaving}
    pauseBackgroundPosters={isLeaving}
    shouldAnimate={animate && !(animateOnFirstLoadOnly && hasLoadedWithAnimations)}
    fixedSquareLayout={fixedSquareLayout}
    isGridHighDensity={fixedSquareLayout || isGridHighDensity}
    isWideGrid={!fixedSquareLayout && isWideGrid}
    videoPreviewMode={videoPreviewMode}
    favoriteIds={isUserSignedIn ? favoriteIds : undefined}
  />;
}

// Keep global modal, authentication and animation updates from reconciling
// every layout group when the grid's inputs have not changed.
const MediaGridContent = memo(function MediaGridContent({
  photos,
  photoLayoutGroups,
  initialViewportCardIndex,
  selectedMedia,
  sortBy,
  shuffleSeed,
  query,
  prioritizeInitialMedia,
  prioritizeInitialPosters = false,
  initialPosterCount,
  pacePosterRequests = prioritizeInitialPosters,
  nativeLazyPosters,
  pauseBackgroundPosters,
  className,
  classNameMedia,
  additionalTile,
  small,
  fixedSquareLayout,
  selectable = true,
  autoplaySmartPreviews = false,
  mainPlaybackMediaId,
  mountPreviewsOnlyWhenVisible = false,
  previewPreloadAheadPx,
  preloadVideoAfterPoster,
  prefetchInitialMediaLinks = true,
  sequenceVideoPreviewStartup = true,
  enableVideoPreviews = true,
  onMediaNavigate,
  shouldAnimate,
  isGridHighDensity,
  isWideGrid,
  videoPreviewMode,
  favoriteIds,
  ...categories
}: Omit<MediaGridProps, 'animate' | 'animateOnFirstLoadOnly' | 'navigationScope'> &
  Pick<AppStateContextType, 'isGridHighDensity' | 'isWideGrid'> & {
    shouldAnimate: boolean
    pauseBackgroundPosters: boolean
    videoPreviewMode: NonNullable<AppStateContextType['videoPreviewMode']>
    favoriteIds?: string[]
  }) {
  const entranceObserverRef = useRef<IntersectionObserver | undefined>(undefined);
  const entranceTargetsRef = useRef(new Set<HTMLElement>());
  const unmeasuredEntrancesRef = useRef(new WeakSet<HTMLElement>());
  const completedEntrancesRef = useRef(new Set<string>());
  const restoredEntranceTime = useRef(-1);
  const finishEntrance = useCallback((tile: HTMLElement) => {
    const id = tile.firstElementChild?.getAttribute('data-preview-id');
    if (id) { completedEntrancesRef.current.add(id); }
    unmeasuredEntrancesRef.current.delete(tile);
    tile.removeAttribute('data-media-grid-enter');
    tile.style.removeProperty('--media-grid-enter-delay');
    if (entranceTargetsRef.current.delete(tile)) {
      entranceObserverRef.current?.unobserve(tile);
    }
  }, []);
  const updateEntrances = useCallback((visibility: Map<HTMLElement, boolean>) => {
    const targets = entranceTargetsRef.current;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let staggerIndex = 0;
    for (const [target, isIntersecting] of visibility) {
      if (!targets.has(target)) { continue; }
      const wasUnmeasured = unmeasuredEntrancesRef.current.delete(target);
      if (target.hasAttribute('data-media-grid-enter')) {
        if (wasUnmeasured && !isIntersecting && !reduceMotion) {
          // The server starts the initial entrances before hydration. If a
          // tile hasn't reached the viewport, let it enter when it does.
          target.removeAttribute('data-media-grid-enter');
          target.style.removeProperty('--media-grid-enter-delay');
          continue;
        }
        // A rapid scroll can put a running animation in a skipped group.
        if (!isIntersecting || reduceMotion) { finishEntrance(target); }
        continue;
      }
      if (!isIntersecting) { continue; }
      if (reduceMotion) {
        finishEntrance(target);
        continue;
      }
      const delay = Math.min(staggerIndex++, INITIAL_FEED_IMAGE_COUNT - 1) *
        MEDIA_ENTRANCE_STAGGER_DELAY;
      target.style.setProperty('--media-grid-enter-delay', `${delay}s`);
      target.setAttribute('data-media-grid-enter', '');
    }
  }, [finishEntrance]);
  const startRestoredEntrances = useCallback(() => {
    const targets = entranceTargetsRef.current;
    if (!shouldAnimate || !targets.size) { return; }
    const visibility = new Map<HTMLElement, boolean>();
    const visible: HTMLElement[] = [];
    const { innerHeight, innerWidth } = window;
    // Read the mounted band in one pass before changing animation styles.
    for (const tile of targets) {
      const { top, bottom, left, right } = tile.getBoundingClientRect();
      if (bottom > 0 && top < innerHeight && right > 0 && left < innerWidth &&
          bottom > top && right > left) {
        visible.push(tile);
      } else if (tile.hasAttribute('data-media-grid-enter')) {
        visibility.set(tile, false);
      }
    }
    // The anchor's batch may have mounted first. Stagger in reading order.
    visible.sort((first, second) => first.compareDocumentPosition(second) &
      Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    for (const tile of visible) { visibility.set(tile, true); }
    restoredEntranceTime.current = performance.now();
    updateEntrances(visibility);
  }, [shouldAnimate, updateEntrances]);
  const observeEntrance = useCallback((element: HTMLDivElement | null) => {
    const id = element?.firstElementChild?.getAttribute('data-preview-id');
    if (!shouldAnimate || !element ||
      (id && completedEntrancesRef.current.has(id)) ||
      typeof IntersectionObserver === 'undefined') { return; }
    const targets = entranceTargetsRef.current;
    const observer = entranceObserverRef.current ??= new IntersectionObserver(entries => {
      // After a scroll jump, the observer can deliver both entry and exit for
      // the same tile. Only its latest visibility should spend animation work.
      const visibility = new Map<HTMLElement, boolean>();
      for (const { target, isIntersecting, time } of entries) {
        if (target instanceof HTMLElement && time >= restoredEntranceTime.current) {
          visibility.set(target, isIntersecting);
        }
      }
      updateEntrances(visibility);
    });
    if (element.hasAttribute('data-media-grid-enter')) {
      unmeasuredEntrancesRef.current.add(element);
    }
    targets.add(element);
    observer.observe(element);
    return () => {
      unmeasuredEntrancesRef.current.delete(element);
      if (element.hasAttribute('data-media-grid-enter')) { finishEntrance(element); }
      if (targets.delete(element)) { observer.unobserve(element); }
    };
  }, [finishEntrance, shouldAnimate, updateEntrances]);
  const tileAspectRatio = fixedSquareLayout
    ? 1 : isWideGrid ? WIDE_GRID_ASPECT_RATIO : GRID_ASPECT_RATIO;
  // AppGrid's main column uses the full width on mobile and up to 956px
  // on desktop. Match the column breakpoints so Next selects a source that
  // fills the card on high-DPR screens without oversizing dense rows.
  const { columnsClass, imageSizes } = small ? {
    columnsClass: '[--media-grid-columns:3] xs:[--media-grid-columns:6]',
    imageSizes: undefined,
  } : isWideGrid ? {
    columnsClass: '[--media-grid-columns:2] sm:[--media-grid-columns:3] ' +
      'xl:[--media-grid-columns:4] 2xl:[--media-grid-columns:5]',
    imageSizes: '(min-width: 96rem) 192px, (min-width: 80rem) 240px, ' +
      '(min-width: 48rem) 25vw, (min-width: 40rem) 33.34vw, 50vw',
  } : isGridHighDensity ? {
    columnsClass: '[--media-grid-columns:2] xs:[--media-grid-columns:4] lg:[--media-grid-columns:6]',
    imageSizes: '(min-width: 64rem) min(12.5vw, 160px), ' +
      '(min-width: 48rem) 18.75vw, (min-width: 24.5rem) 25vw, 50vw',
  } : {
    columnsClass: '[--media-grid-columns:2] sm:[--media-grid-columns:4] ' +
      'md:[--media-grid-columns:3] lg:[--media-grid-columns:4]',
    imageSizes: '(min-width: 64rem) min(18.75vw, 240px), ' +
      '(min-width: 40rem) 25vw, 50vw',
  };
  const windowMedia = Boolean(tileAspectRatio) && photos.length > GRID_WINDOW_THRESHOLD;
  const groupFixedTiles = Boolean(tileAspectRatio) && !additionalTile;
  const pathname = usePathname();
  const router = useRouter();
  const linkSortBy = sortBy ?? getFeedSortByFromPath(pathname);
  const { ref: tileGridRef, range: nearbyBatches } = useNearbyGridBatches(
    photos.length, tileAspectRatio, columnsClass, groupFixedTiles, initialViewportCardIndex,
    startRestoredEntrances,
  );
  useLayoutEffect(() => {
    const grid = tileGridRef.current;
    if (!shouldAnimate || !grid) { return; }
    const onAnimationFinished = (event: AnimationEvent) => {
      const tile = event.target;
      if (event.animationName === 'media-grid-enter' && tile instanceof HTMLElement &&
          tile.hasAttribute('data-media-grid-enter')) { finishEntrance(tile); }
    };
    grid.addEventListener('animationend', onAnimationFinished);
    grid.addEventListener('animationcancel', onAnimationFinished);
    return () => {
      grid.removeEventListener('animationend', onAnimationFinished);
      grid.removeEventListener('animationcancel', onAnimationFinished);
    };
  }, [finishEntrance, shouldAnimate, tileGridRef]);
  const focusedLink = useRef<HTMLAnchorElement | null>(null);
  useLayoutEffect(() => {
    const previous = focusedLink.current;
    const grid = tileGridRef.current;
    if (!previous || previous.isConnected || !grid || document.activeElement !== document.body) {
      return;
    }
    const id = previous.dataset.mediaId;
    const replacement = id && typeof CSS !== 'undefined' && CSS.escape
      ? grid.querySelector<HTMLAnchorElement>(`a[data-media-id="${CSS.escape(id)}"]`)
      : Array.from(grid.querySelectorAll<HTMLAnchorElement>('a[data-media-id]'))
        .find(link => link.dataset.mediaId === id);
    if (!replacement) { return; }
    replacement.focus({ preventScroll: true });
  });
  // Leave room for hydration and feed requests on HTTP/1.1. The viewport
  // scheduler picks up the other posters as soon as Grid becomes interactive.
  const eagerImageCount = initialPosterCount ?? (pacePosterRequests
    ? CRITICAL_GRID_POSTER_COUNT
    : prioritizeInitialMedia ? INITIAL_FEED_IMAGE_COUNT : INITIAL_GRID_IMAGE_COUNT);
  // Only warm the configured Drive origin when the eager image set uses it.
  const hasEagerDrivePoster = useMemo(() => photos.slice(0, eagerImageCount).some(photo =>
    photo.mediaType === 'video' && isGeneratedDrivePoster(photo.posterUrl),
  ), [eagerImageCount, photos]);
  if (drivePosterOrigin && hasEagerDrivePoster) { preconnect(drivePosterOrigin); }
  const favorites = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const tileBatches = useMemo(() => groupFixedTiles ? undefined : sliceTileBatches(photos),
    [groupFixedTiles, photos]);
  const layoutGroups = useMemo(() => groupFixedTiles
    ? photoLayoutGroups ?? getGridLayoutGroups(photos)
    : undefined, [groupFixedTiles, photoLayoutGroups, photos]);
  const { renderedPrefix, visitedGroups } = useRestoredGridLinks(
    layoutGroups?.length ?? 0,
    initialViewportCardIndex,
    Math.floor(nearbyBatches.first / GRID_BATCHES_PER_LAYOUT_GROUP),
    Math.floor(nearbyBatches.last / GRID_BATCHES_PER_LAYOUT_GROUP),
  );
  const [smartSelection, setSmartSelection] = useState({
    positions: [] as PreviewPosition[],
    isTouchSelection: false,
  });
  const { positions: smartPreviewPositions, isTouchSelection } = smartSelection;
  const mainPlayerSuspendsPreviews = useDetailPreviewSuspended(mainPlaybackMediaId);
  const [focusedPreview, setFocusedPreview] = useState<PreviewPosition>();
  const previewGroupId = useId();
  const gridRef = useRef<HTMLDivElement>(null);
  const mousePreviewPointRef = useRef<PreviewPoint | undefined>(undefined);
  const smartPreviewIdsByBatch = useMemo(() => {
    if (!smartPreviewPositions.length) { return; }
    const selections = new Map<number, Set<string>>();
    for (const position of smartPreviewPositions) {
      const index = getCurrentPreviewIndex(position, photos);
      if (index < 0) { continue; }
      const batch = Math.floor(index / GRID_RENDER_BATCH_SIZE);
      const ids = selections.get(batch) ?? new Set<string>();
      ids.add(position.id);
      selections.set(batch, ids);
    }
    return selections;
  }, [photos, smartPreviewPositions]);
  const focusedBatch = focusedPreview === undefined
    ? undefined
    : Math.floor(getCurrentPreviewIndex(focusedPreview, photos) / GRID_RENDER_BATCH_SIZE);
  const smartActivationFrameRef = useRef<number | undefined>(undefined);
  const pendingSmartCardRef = useRef<{
    getCard: () => HTMLElement | null | undefined
    includeAdjacentRows: boolean
  } | undefined>(undefined);
  const activeSmartCardRef = useRef<{
    id: string
    includeAdjacentRows: boolean
  } | undefined>(undefined);
  const areSmartPreviewsSuspended = !enableVideoPreviews || shouldSuspendDetailSmartPreviews(
    videoPreviewMode,
    mainPlaybackMediaId !== undefined,
    mainPlayerSuspendsPreviews,
  );
  const {
    isSelectingMedia,
    selectedMediaIds,
    setSelectedMediaIds,
  } = useSelectMediaState();
  const manualSmartPreviews = videoPreviewMode === 'smart' && !autoplaySmartPreviews;
  const followsSmartInput = !isSelectingMedia && enableVideoPreviews && manualSmartPreviews;
  const allowIdlePreviewWarmup = useIdleGridPreviewsAllowed(enableVideoPreviews && manualSmartPreviews);
  const committedPhotos = useRef(photos);
  useLayoutEffect(() => { committedPhotos.current = photos; }, [photos]);
  useEffect(() => {
    if (!followsSmartInput) { return; }
    const syncActivePreviews = (event: Event) => {
      const { activeIds, origin, positions, isTouchSelection = false } = (
        event as CustomEvent<SmartPreviewActivationDetail>
      ).detail;
      if (isTouchSelection) { mousePreviewPointRef.current = undefined; }
      const nextPositions = origin === gridRef.current && positions
        ? positions
        : activeIds.flatMap(id => {
          const index = committedPhotos.current.findLastIndex(photo => photo.id === id);
          return index < 0 ? [] : [{ id, index }];
        });
      setSmartSelection(current => (
        current.isTouchSelection === isTouchSelection &&
        current.positions.length === nextPositions.length &&
        current.positions.every(({ id, index }, offset) =>
          nextPositions[offset].id === id && nextPositions[offset].index === index)
      ) ? current : { positions: nextPositions, isTouchSelection });
    };
    window.addEventListener(SMART_PREVIEW_ACTIVATION_EVENT, syncActivePreviews);
    return () => window.removeEventListener(
      SMART_PREVIEW_ACTIVATION_EVENT,
      syncActivePreviews,
    );
  }, [followsSmartInput]);
  const queueSmartRows = useCallback((
    getCard: () => HTMLElement | null | undefined,
    includeAdjacentRows: boolean,
  ) => {
    pendingSmartCardRef.current = { getCard, includeAdjacentRows };
    if (smartActivationFrameRef.current !== undefined) { return; }
    smartActivationFrameRef.current = requestAnimationFrame(() => {
      smartActivationFrameRef.current = undefined;
      const pending = pendingSmartCardRef.current;
      pendingSmartCardRef.current = undefined;
      const grid = gridRef.current;
      const activeCard = pending?.getCard();
      if (!pending || !grid || !activeCard || !grid.contains(activeCard)) { return; }
      const { includeAdjacentRows } = pending;
      const activeId = activeCard.dataset.previewId;
      const current = activeSmartCardRef.current;
      if (!activeId ||
        (current?.id === activeId && current.includeAdjacentRows === includeAdjacentRows)) {
        return;
      }
      activeSmartCardRef.current = { id: activeId, includeAdjacentRows };
      setFocusedPreview(getPreviewPosition(activeCard));
      // Fixed aspect ratio tiles fill the grid in DOM order. Measure the
      // target row and its neighbors without walking the accumulated feed.
      const cards = isWideGrid || GRID_ASPECT_RATIO !== 0
        ? getNearbyRowCards(activeCard, includeAdjacentRows)
        : Array.from(grid.querySelectorAll<HTMLElement>(
          '[data-media-smart-preview-card]',
        ));
      // Entrance animations transform wrappers temporarily, so
      // viewport coordinates can temporarily split one visual row. offsetTop
      // on the direct grid child is stable because transforms do not affect
      // layout. Scope the scan to this grid to avoid remeasuring every loaded
      // infinite-scroll page on each touch move.
      const activeIds = getSmartPreviewIds(cards.flatMap(item => {
        const id = item.dataset.previewId;
        return id ? [{ id, layoutTop: getDocumentLayoutTop(item) }] : [];
      }), activeId, includeAdjacentRows);
      const positions = cards.flatMap(card => {
        if (!activeIds.has(card.dataset.previewId ?? '')) { return []; }
        const position = getPreviewPosition(card);
        return position ? [position] : [];
      });
      window.dispatchEvent(new CustomEvent<SmartPreviewActivationDetail>(
        SMART_PREVIEW_ACTIVATION_EVENT,
        { detail: { activeIds: [...activeIds], positions, origin: grid, isTouchSelection: includeAdjacentRows } },
      ));
    });
  }, [isWideGrid]);

  const cancelQueuedSmartRows = useCallback(() => {
    mousePreviewPointRef.current = undefined;
    activeSmartCardRef.current = undefined;
    pendingSmartCardRef.current = undefined;
    if (smartActivationFrameRef.current !== undefined) {
      cancelAnimationFrame(smartActivationFrameRef.current);
      smartActivationFrameRef.current = undefined;
    }
  }, []);

  useEffect(() => {
    if (!followsSmartInput) { return; }
    const onScroll = (event: Event) => {
      const pointer = mousePreviewPointRef.current;
      const grid = gridRef.current;
      if (!pointer || !grid || (event.target instanceof Element &&
        !event.target.contains(grid))) { return; }
      // The mouse still hovers the card that scrolls under it. A touch
      // selection stays on the cards the user touched during the swipe.
      queueSmartRows(() => document.elementFromPoint(pointer.x, pointer.y)
        ?.closest<HTMLElement>('[data-preview-id]'), false);
    };
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      cancelQueuedSmartRows();
    };
  }, [cancelQueuedSmartRows, followsSmartInput, queueSmartRows]);

  const trackTouch = (event: React.TouchEvent<HTMLDivElement>) => {
    if (!followsSmartInput || event.touches.length !== 1) { return; }
    const { clientX: x, clientY: y } = event.touches[0];
    mousePreviewPointRef.current = undefined;
    queueSmartRows(() => findPreviewCardAtPoint(x, y), true);
  };
  const trackMouse = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!followsSmartInput || event.pointerType !== 'mouse') { return; }
    mousePreviewPointRef.current = { x: event.clientX, y: event.clientY };
    const target = event.target;
    queueSmartRows(() => (target as Element).closest<HTMLElement>('[data-preview-id]') ?? undefined, false);
  };
  const renderTileMedia = useCallback<GridTileMediaRenderer>((
    photo, index, categories, isSmartSelected, isTouchSelected, isFocused,
    linkClassName, isSelectedCard,
  ) => <MediaMedium
      className={clsx('flex w-full h-full', linkClassName)}
      {...{
        photo,
        imageSizes,
        sortBy: linkSortBy,
        shuffleSeed,
        query,
        ...categories,
        enableVideoPreview: enableVideoPreviews,
        onNavigateStart: onMediaNavigate,
        // Let Next warm the first viewport using its route-aware mode.
        // A forced dynamic prefetch competes with posters and grid pages
        // by fetching each detail's primary record and related set.
        prefetch: prefetchInitialMediaLinks && index < 6 ? null : false,
        selected: isSelectedCard,
        initiallyLoadPreviewImage: index < eagerImageCount,
        // Reserve the initial boost for the browsing grid. Detail cards
        // leave the early high-priority requests to the hero.
        prioritizePoster: prioritizeInitialPosters && index < CRITICAL_GRID_POSTER_COUNT,
        pacePosterRequests,
        nativeLazyPosters,
        pauseBackgroundPosters,
        pausePosterProbe: mainPlayerSuspendsPreviews,
        // Keep the first rows in the initial HTML. Once the user scrolls
        // far enough, release their media like any other offscreen batch.
        deferOffscreenMedia: Boolean(tileAspectRatio) &&
          index >= FIRST_GRID_BATCH_SIZE,
        observeMediaPreload: true,
        preloadVideoPreview: !areSmartPreviewsSuspended &&
          !mountPreviewsOnlyWhenVisible &&
          (!manualSmartPreviews || allowIdlePreviewWarmup) &&
          !(followsSmartInput && isTouchSelected) &&
          shouldPreloadGridPreview(videoPreviewMode),
        preloadVideoAfterPoster,
        autoPreviewEnabled: !areSmartPreviewsSuspended &&
          shouldAutoplayGridPreview(
            videoPreviewMode,
            autoplaySmartPreviews,
            isSmartSelected,
          ),
        smartPreviewSelected: followsSmartInput && isSmartSelected,
        mountPreviewOnlyWhenVisible: mountPreviewsOnlyWhenVisible,
        previewPreloadAheadPx,
        previewGroupId,
        sequencePreviewStartup: sequenceVideoPreviewStartup,
        previewStartupPriority: isFocused,
        // Smart mode uses the hovered row on desktop and three rows
        // on touch. The targeted video gets first startup priority.
        hoverPreviewEnabled: videoPreviewMode === 'off',
      }}
    />, [
    allowIdlePreviewWarmup, areSmartPreviewsSuspended, autoplaySmartPreviews,
    eagerImageCount, enableVideoPreviews, followsSmartInput, imageSizes, mainPlayerSuspendsPreviews,
    linkSortBy, manualSmartPreviews, mountPreviewsOnlyWhenVisible, nativeLazyPosters, onMediaNavigate,
    pacePosterRequests, pauseBackgroundPosters, prefetchInitialMediaLinks, preloadVideoAfterPoster,
    previewGroupId, previewPreloadAheadPx, prioritizeInitialPosters, query,
    sequenceVideoPreviewStartup, shuffleSeed, tileAspectRatio, videoPreviewMode,
  ]);

  // Offscreen links have no preview state. Keep their renderer independent of
  // player and preview preferences so a deep feed can reuse its dormant groups.
  const pathParts = getMediaPathParts({
    ...categories, sortBy: linkSortBy, shuffleSeed, query,
  });
  const tileStyle = useMemo(() => tileAspectRatio ? { aspectRatio: tileAspectRatio } : undefined,
    [tileAspectRatio]);
  const linkClassName = clsx(
    tileAspectRatio && 'media-grid-fixed-card',
    isSelectingMedia && 'pointer-events-none',
    classNameMedia,
  );
  const renderTile = useCallback<GridTileRenderer>((
    photo, index, categories, isSmartSelected, isTouchSelected, isFocused,
    isFavorite, pathParts, renderMedia,
  ) => {
    // Keep the entrance stagger bounded when restoring or appending pages.
    const animateTile = shouldAnimate && index < INITIAL_FEED_IMAGE_COUNT;
    const isSelected = selectedMediaIds?.includes(photo.id) ?? false;
    const isSelectedCard = photo.id === selectedMedia?.id;
    const showFavorite = !isSelectingMedia && isFavorite;
    const bareLink = !renderMedia && !isSelectingMedia && !showFavorite;
    const useLinkAsTile = groupFixedTiles && bareLink && !animateTile;
    const tileAttributes = {
      'data-preview-id': photo.id,
      'data-media-smart-preview-card': '',
    };
    const dormantLink = !renderMedia && <a
      key={useLinkAsTile ? photo.id : undefined}
      {...(bareLink ? tileAttributes : undefined)}
      href={formatMediaPath(photo, pathParts)}
      data-media-id={photo.id}
      data-media-dormant-link=""
      aria-label={altTextForMedia(photo)}
      className={clsx(
        bareLink ? clsx(TILE_CLASS_NAME, useLinkAsTile && 'w-full') : 'flex w-full h-full group relative',
        'bg-dim active:brightness-75',
        isSelectedCard && 'brightness-50',
        linkClassName,
      )}
      style={bareLink ? tileStyle : undefined}
    />;
    if (useLinkAsTile) { return dormantLink; }
    return <div
      key={photo.id}
      ref={renderMedia ? observeEntrance : undefined}
      data-media-grid-enter={animateTile ? '' : undefined}
      style={animateTile ? {
        '--media-grid-enter-delay': `${index * MEDIA_ENTRANCE_STAGGER_DELAY}s`,
      } as CSSProperties : undefined}
    >
      {bareLink ? dormantLink : <div
        {...tileAttributes}
        className={clsx(TILE_CLASS_NAME, windowMedia && 'media-grid-defer-paint')}
        style={tileStyle}
      >
        {renderMedia
          ? renderMedia(photo, index, categories, isSmartSelected, isTouchSelected,
            isFocused, linkClassName, isSelectedCard)
          : dormantLink}
        {showFavorite && <GridFavoriteIndicator />}
        {isSelectingMedia &&
          <SelectTileOverlay
            isSelected={isSelected}
            onSelectChange={() => setSelectedMediaIds?.(isSelected
              ? (selectedMediaIds ?? []).filter(id => id !== photo.id)
              : (selectedMediaIds ?? []).concat(photo.id),
            )}
          />}
      </div>}
    </div>;
  }, [
    groupFixedTiles, isSelectingMedia, linkClassName, observeEntrance,
    selectedMedia?.id, selectedMediaIds, setSelectedMediaIds,
    shouldAnimate, tileStyle, windowMedia,
  ]);
  const focusedPreviewId = focusedPreview?.id;
  const renderBatch = useCallback((
    batch: Media[], index: number, categories: MediaSetCategory, inMediaBand: boolean,
    favorites: ReadonlySet<string>,
    pathParts: MediaPathParts,
  ) => (
    <GridTileBatch
      key={index}
      photos={batch}
      offset={index * GRID_RENDER_BATCH_SIZE}
      categories={categories}
      favorites={favorites}
      pathParts={pathParts}
      renderTile={renderTile}
      smartPreviewIds={(inMediaBand && smartPreviewIdsByBatch?.get(index)) || EMPTY_PREVIEW_IDS}
      isTouchSelection={inMediaBand && isTouchSelection}
      focusedPreviewId={inMediaBand && focusedBatch === index ? focusedPreviewId : undefined}
      renderMedia={inMediaBand ? renderTileMedia : undefined}
    />
  ), [
    focusedBatch, focusedPreviewId, isTouchSelection,
    renderTile, renderTileMedia, smartPreviewIdsByBatch,
  ]);
  const tileGridClassName = clsx('grid items-center', GRID_GAP_CLASSNAME, columnsClass,
    'grid-cols-[repeat(var(--media-grid-columns),minmax(0,1fr))]');
  return (
    <div
      ref={gridRef}
      onTouchStart={followsSmartInput ? trackTouch : undefined}
      onTouchMove={followsSmartInput ? trackTouch : undefined}
      {...{ [DATA_KEY_MEDIA_GRID]: selectable, className }}
    >
      <div
        ref={tileGridRef}
        data-media-grid-layout={groupFixedTiles ? 'grouped' : 'flat'}
        style={groupFixedTiles && windowMedia ? {
          '--media-grid-group-size': GRID_LAYOUT_GROUP_SIZE,
          '--media-grid-tile-aspect': tileAspectRatio,
        } as CSSProperties : undefined}
        onClick={event => {
          if (event.defaultPrevented || event.button !== 0 || event.altKey ||
              event.ctrlKey || event.metaKey || event.shiftKey ||
              !(event.target instanceof Element)) { return; }
          // Dormant cards keep normal anchor behavior for opening in another
          // tab. Only same-tab clicks need the App Router and scroll snapshot.
          const link = event.target.closest<HTMLAnchorElement>('a[data-media-dormant-link]');
          const href = link?.getAttribute('href');
          if (!link || !event.currentTarget.contains(link) || !href?.startsWith('/') ||
              href.startsWith('//')) { return; }
          event.preventDefault();
          onMediaNavigate?.();
          rememberMediaScrollPosition(link.dataset.mediaId, link);
          router.push(href, { scroll: false });
        }}
        onFocus={event => {
          if (event.target instanceof HTMLAnchorElement && event.target.dataset.mediaId) {
            focusedLink.current = event.target;
          }
        }}
        onBlur={event => {
          if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
            focusedLink.current = null;
          }
        }}
        onPointerDown={event => {
          // A finger landing on a card can start a scroll. With automatic
          // previews off, only a mouse can request a hovered preview.
          if (isSelectingMedia || !enableVideoPreviews ||
            (videoPreviewMode === 'off' && event.pointerType !== 'mouse')) { return; }
          const card = (event.target as HTMLElement | null)
            ?.closest<HTMLElement>('[data-preview-id]');
          if (card?.dataset.previewId) {
            setFocusedPreview(getPreviewPosition(card));
          }
          trackMouse(event);
        }}
        onPointerMove={followsSmartInput ? trackMouse : undefined}
        onPointerOver={followsSmartInput ? trackMouse : undefined}
        onPointerLeave={event => {
          if (event.pointerType === 'mouse') {
            setFocusedPreview(undefined);
            cancelQueuedSmartRows();
            if (followsSmartInput) {
              window.dispatchEvent(new CustomEvent<SmartPreviewActivationDetail>(
                SMART_PREVIEW_ACTIVATION_EVENT,
                { detail: { activeIds: [] } },
              ));
            }
          }
        }}
        className={groupFixedTiles
          ? clsx('flex flex-col', GRID_GAP_CLASSNAME, windowMedia && 'media-grid-size-container')
          : clsx(tileGridClassName, windowMedia ? 'grid-flow-row' : 'grid-flow-row-dense')}
      >
        {layoutGroups ? layoutGroups.map((groupPhotos, group) => {
          const start = group * GRID_BATCHES_PER_LAYOUT_GROUP;
          const end = start + Math.ceil(groupPhotos.length / GRID_RENDER_BATCH_SIZE) - 1;
          const first = windowMedia ? Math.max(start, nearbyBatches.first) : start;
          const last = windowMedia ? Math.min(end, nearbyBatches.last) : end;
          // Use the same empty range on either side of the viewport so
          // scrolling only updates the groups whose mounted batches change.
          const firstActiveBatch = first <= last ? first - start : 0;
          const lastActiveBatch = first <= last ? last - start : -1;
          const showLinks = group < renderedPrefix || visitedGroups.has(group) ||
            first <= last || groupPhotos.length !== GRID_LAYOUT_GROUP_SIZE;
          return <GridLayoutGroup key={group}
            photos={groupPhotos}
            {...{ start, firstActiveBatch, lastActiveBatch, showLinks, categories, favorites,
              pathParts, renderTile, renderBatch }}
            className={tileGridClassName}
          />;
        }) : tileBatches?.map((batch, index) => renderBatch(
          batch, index, categories,
          !windowMedia || (index >= nearbyBatches.first && index <= nearbyBatches.last),
          favorites, pathParts,
        ))}
        {additionalTile && <div key="more">{additionalTile}</div>}
      </div>
    </div>
  );
});

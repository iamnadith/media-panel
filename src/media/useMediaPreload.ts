'use client';

import { RefObject, useEffect, useState } from 'react';

// Images are prepared well before they enter the viewport. Once a card has
// entered that window its image stays mounted, so scrolling back does not
// visibly remove and recreate the poster. Native lazy loading and the browser
// cache still control when bytes are fetched and decoded.
// One shared observer keeps initial large-grid activation inexpensive.
const PRELOAD_AHEAD_PX = 2000;
const RELEASE_BEHIND_PX = 500;

type Entry = {
  // The first report after changing margins must also apply an offscreen result.
  isInRange?: boolean
  rangeObserver?: RangeObserver
  setInRange: (inRange: boolean) => void
  setRetained?: (retained: boolean) => void
  setVisible?: (visible: boolean) => void
  viewportTime: number
}

type RangeObserver = {
  observer: IntersectionObserver
  rootMargin: string
  targetCount: number
}

const entriesByElement = new WeakMap<Element, Entry>();
let activeEntryCount = 0;
const observers = new Map<string, RangeObserver>();
let viewportObserver: IntersectionObserver | undefined;
const retainedEntries = new Set<Entry>();
const pendingRangeEntries = new Map<Entry, boolean>();
const pendingViewportEntries = new Map<Entry, boolean>();
// Keep a bounded nearby history so quick back/forward scrolling is stable
// without retaining decoded bitmaps for an unbounded full-page feed.
const MAX_RETAINED_IMAGES = 48;
let arePageListenersAttached = false;
let initialGroupIntersections: WeakMap<HTMLElement, boolean> | undefined;

const isInPreloadRange = (
  element: HTMLElement,
  preloadAheadPx: number,
  releaseBehindPx: number,
) => {
  const { bottom, left, right, top } = element.getBoundingClientRect();
  return bottom > -releaseBehindPx &&
    right > 0 &&
    top < window.innerHeight + preloadAheadPx &&
    left < window.innerWidth;
};

const canIntersectViewport = (tile: HTMLElement) => {
  const group = tile.closest<HTMLElement>('[data-media-grid-layout-group]');
  if (!group) { return true; }
  if (!initialGroupIntersections) {
    initialGroupIntersections = new WeakMap();
    // Reuse the group bounds only while this commit's mount effects run.
    queueMicrotask(() => { initialGroupIntersections = undefined; });
  }
  const cached = initialGroupIntersections.get(group);
  if (cached !== undefined) { return cached; }
  const { top, bottom, left, right, width, height } = group.getBoundingClientRect();
  const mayIntersect = width <= 0 || height <= 0 || (
    bottom > 0 && right > 0 && top < window.innerHeight && left < window.innerWidth
  );
  initialGroupIntersections.set(group, mayIntersect);
  return mayIntersect;
};

const retainEntry = (entry: Entry) => {
  if (!entry.setRetained) { return; }
  const wasRetained = retainedEntries.delete(entry);
  retainedEntries.add(entry);
  if (!wasRetained) { entry.setRetained(true); }
};

const pruneRetainedEntries = () => {
  for (const entry of retainedEntries) {
    if (retainedEntries.size <= MAX_RETAINED_IMAGES) { break; }
    // Never evict a card that is still in the viewport/preload range. Doing
    // so makes its poster disappear for a frame while a new row is entering,
    // which is the black flash seen during fast grid scrolling.
    if (entry.isInRange) { continue; }
    retainedEntries.delete(entry);
    entry.setRetained?.(false);
  }
};

const setEntryRange = (entry: Entry, isInRange: boolean) => {
  if (entry.isInRange === isInRange) { return; }
  entry.isInRange = isInRange;
  entry.setInRange(isInRange);
  if (isInRange) { retainEntry(entry); }
};

const recordRangeEntries = (
  rangeObserver: RangeObserver,
  changes: IntersectionObserverEntry[],
) => {
  changes.forEach(change => {
    const entry = entriesByElement.get(change.target);
    if (!entry || entry.rangeObserver !== rangeObserver) { return; }
    pendingRangeEntries.set(entry, change.isIntersecting);
    if (!entry.setVisible || change.time <= entry.viewportTime) { return; }
    // The wider observer already provides geometry clipped by scrolling
    // ancestors. Visible cards can claim priority in the same update, without
    // waiting for the dedicated observer or forcing another layout read.
    const { top, bottom, left, right } = change.intersectionRect;
    const isVisible = change.isIntersecting && bottom > Math.max(0, top) &&
      right > Math.max(0, left) && top < window.innerHeight && left < window.innerWidth;
    entry.viewportTime = change.time;
    pendingViewportEntries.set(entry, isVisible);
  });
};

const applyRangeEntries = () => {
  if (document.hidden) { return; }
  // IntersectionObserver delivers the changed cards together and React
  // batches their state updates. Start poster work in that task.
  pendingRangeEntries.forEach((inRange, entry) => { setEntryRange(entry, inRange); });
  pendingRangeEntries.clear();
  // Apply the limit after the whole batch, including cards that just left the
  // range. Exit-only batches can free retained images too.
  pruneRetainedEntries();
};

const applyViewportEntries = () => {
  if (document.hidden) { return; }
  pendingViewportEntries.forEach((visible, entry) => { entry.setVisible?.(visible); });
  pendingViewportEntries.clear();
};

const getObserver = (preloadAheadPx: number, releaseBehindPx: number) => {
  if (typeof IntersectionObserver === 'undefined') { return undefined; }
  // In the usual downward scroll direction, the bottom margin is ahead and
  // the top margin keeps recently viewed images available behind the user.
  const rootMargin = `${releaseBehindPx}px 0px ${preloadAheadPx}px 0px`;
  const existing = observers.get(rootMargin);
  if (existing) { return existing; }
  const rangeObserver: RangeObserver = {
    rootMargin,
    targetCount: 0,
    observer: new IntersectionObserver(observerEntries => {
      recordRangeEntries(rangeObserver, observerEntries);
      applyRangeEntries();
      applyViewportEntries();
    }, { root: null, rootMargin, threshold: 0 }),
  };
  observers.set(rootMargin, rangeObserver);
  return rangeObserver;
};

const updateViewportEntries = (changes: IntersectionObserverEntry[]) => {
  for (const change of changes) {
    const entry = entriesByElement.get(change.target);
    if (entry?.setVisible && change.time >= entry.viewportTime) {
      entry.viewportTime = change.time;
      pendingViewportEntries.set(entry, change.isIntersecting);
    }
  }
  applyViewportEntries();
};

const getViewportObserver = () => {
  if (typeof IntersectionObserver === 'undefined') { return undefined; }
  viewportObserver ??= new IntersectionObserver(updateViewportEntries);
  return viewportObserver;
};

const onPageShow = () => {
  if (document.hidden) { return; }
  // Flush decisions the browser already computed without synchronously
  // measuring every card. Normal observer delivery handles the next frame.
  observers.forEach(rangeObserver => {
    recordRangeEntries(rangeObserver, rangeObserver.observer.takeRecords());
  });
  applyRangeEntries();
  updateViewportEntries(viewportObserver?.takeRecords() ?? []);
};

const attachPageListeners = () => {
  if (arePageListenersAttached) { return; }
  arePageListenersAttached = true;
  window.addEventListener('pageshow', onPageShow);
  document.addEventListener('visibilitychange', onPageShow);
};

const detachPageListeners = () => {
  if (!arePageListenersAttached || activeEntryCount > 0) { return; }
  arePageListenersAttached = false;
  pendingRangeEntries.clear();
  pendingViewportEntries.clear();
  viewportObserver?.disconnect();
  viewportObserver = undefined;
  retainedEntries.clear();
  window.removeEventListener('pageshow', onPageShow);
  document.removeEventListener('visibilitychange', onPageShow);
};

export default function useMediaPreload({
  ref,
  enabled = true,
  preloadAheadPx = PRELOAD_AHEAD_PX,
  releaseBehindPx = RELEASE_BEHIND_PX,
  deferInitialMeasurement = false,
  trackPreloadRange = true,
  trackViewport = false,
  measureInitialViewport = false,
  retainAfterLeavingRange = true,
  getObservationTarget,
}: {
  ref: RefObject<HTMLElement | null>
  enabled?: boolean
  preloadAheadPx?: number
  releaseBehindPx?: number
  deferInitialMeasurement?: boolean
  trackPreloadRange?: boolean
  trackViewport?: boolean
  measureInitialViewport?: boolean
  retainAfterLeavingRange?: boolean
  getObservationTarget?: (element: HTMLElement) => HTMLElement
}) {
  const [isInRange, setIsInRange] = useState(false);
  const [hasBeenInRange, setHasBeenInRange] = useState(false);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const anchor = ref.current;
    if (!enabled || !anchor || (!trackPreloadRange && !trackViewport)) {
      setIsInRange(false);
      setHasBeenInRange(false);
      setIsVisible(false);
      return;
    }
    const element = getObservationTarget?.(anchor) ?? anchor;
    const rangeObserver = trackPreloadRange
      ? getObserver(preloadAheadPx, releaseBehindPx)
      : undefined;
    if (!trackPreloadRange) {
      // Disabling the range disconnects the observer that would clear it.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsInRange(false);
      setHasBeenInRange(false);
    }
    const entry: Entry = {
      rangeObserver,
      viewportTime: -Infinity,
      setInRange: setIsInRange,
      setRetained: trackPreloadRange && retainAfterLeavingRange ? setHasBeenInRange : undefined,
      setVisible: trackViewport ? setIsVisible : undefined,
    };
    entriesByElement.set(element, entry);
    activeEntryCount++;
    attachPageListeners();
    // Grid posters already use native lazy loading. Let the browser measure
    // a newly mounted batch together instead of reading layout for every card.
    if (trackPreloadRange && (!deferInitialMeasurement || !rangeObserver) && !document.hidden) {
      setEntryRange(entry, isInPreloadRange(element, preloadAheadPx, releaseBehindPx));
      pruneRetainedEntries();
    }
    if (rangeObserver) {
      rangeObserver.targetCount++;
      rangeObserver.observer.observe(element);
    }
    const viewport = trackViewport ? getViewportObserver() : undefined;
    if (trackViewport && (measureInitialViewport || !viewport)) {
      // A scroll jump can enable an entirely new batch. Give cards already
      // on screen their image immediately while the observer starts tracking.
      const visible = canIntersectViewport(element) && isInPreloadRange(element, 0, 0);
      if (visible && deferInitialMeasurement && rangeObserver && !document.hidden &&
          preloadAheadPx >= 0 && releaseBehindPx >= 0) {
        // The viewport is inside the preload band. Publish both together
        // so the first range notification does not rerender visible cards.
        setEntryRange(entry, true);
      }
      setIsVisible(visible);
    }
    viewport?.observe(element);

    return () => {
      if (rangeObserver) {
        rangeObserver.targetCount--;
        if (rangeObserver.targetCount === 0) {
          rangeObserver.observer.disconnect();
          observers.delete(rangeObserver.rootMargin);
        } else {
          rangeObserver.observer.unobserve(element);
        }
      }
      viewport?.unobserve(element);
      entriesByElement.delete(element);
      activeEntryCount--;
      pendingRangeEntries.delete(entry);
      pendingViewportEntries.delete(entry);
      retainedEntries.delete(entry);
      detachPageListeners();
    };
  }, [
    deferInitialMeasurement, enabled, getObservationTarget, measureInitialViewport, preloadAheadPx,
    ref, releaseBehindPx, retainAfterLeavingRange, trackPreloadRange, trackViewport,
  ]);

  return {
    isInRange: enabled && trackPreloadRange && isInRange,
    isVisible: enabled && isVisible,
    shouldLoad: enabled && trackPreloadRange &&
      (isInRange || (retainAfterLeavingRange && hasBeenInRange)),
  };
}

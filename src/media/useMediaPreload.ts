'use client';

import { RefObject, useEffect, useId, useState } from 'react';

// Images are prepared well before they enter the viewport. Once a card has
// entered that window its image stays mounted, so scrolling back does not
// visibly remove and recreate the poster. Native lazy loading and the browser
// cache still control when bytes are fetched and decoded.
// One shared observer keeps initial large-grid activation inexpensive.
const PRELOAD_AHEAD_PX = 2000;
const RELEASE_BEHIND_PX = 500;

type Entry = {
  id: string
  isInRange: boolean
  setInRange: (inRange: boolean) => void
  setRetained: (retained: boolean) => void
  setVisible?: (visible: boolean) => void
}

const entries = new Map<string, Entry>();
const idsByElement = new WeakMap<Element, string>();
const observers = new Map<string, IntersectionObserver>();
let viewportObserver: IntersectionObserver | undefined;
const retainedEntries = new Set<string>();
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
  const wasRetained = retainedEntries.delete(entry.id);
  retainedEntries.add(entry.id);
  if (!wasRetained) { entry.setRetained(true); }
};

const pruneRetainedEntries = () => {
  for (const id of retainedEntries) {
    if (retainedEntries.size <= MAX_RETAINED_IMAGES) { break; }
    // Never evict a card that is still in the viewport/preload range. Doing
    // so makes its poster disappear for a frame while a new row is entering,
    // which is the black flash seen during fast grid scrolling.
    const retainedEntry = entries.get(id);
    if (retainedEntry?.isInRange) { continue; }
    retainedEntries.delete(id);
    retainedEntry?.setRetained(false);
  }
};

const setEntryRange = (entry: Entry, isInRange: boolean) => {
  if (entry.isInRange === isInRange) { return; }
  entry.isInRange = isInRange;
  entry.setInRange(isInRange);
  if (isInRange) { retainEntry(entry); }
};

const recordRangeEntries = (changes: IntersectionObserverEntry[]) => {
  changes.forEach(change => {
    const id = idsByElement.get(change.target);
    const entry = id ? entries.get(id) : undefined;
    if (entry) { pendingRangeEntries.set(entry, change.isIntersecting); }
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

const getObserver = (preloadAheadPx: number, releaseBehindPx: number) => {
  if (typeof IntersectionObserver === 'undefined') { return undefined; }
  // In the usual downward scroll direction, the bottom margin is ahead and
  // the top margin keeps recently viewed images available behind the user.
  const rootMargin = `${releaseBehindPx}px 0px ${preloadAheadPx}px 0px`;
  const existing = observers.get(rootMargin);
  if (existing) { return existing; }
  const observer = new IntersectionObserver(observerEntries => {
    recordRangeEntries(observerEntries);
    applyRangeEntries();
  }, { root: null, rootMargin, threshold: 0 });
  observers.set(rootMargin, observer);
  return observer;
};

const updateViewportEntries = (changes: IntersectionObserverEntry[]) => {
  for (const change of changes) {
    const id = idsByElement.get(change.target);
    const entry = id ? entries.get(id) : undefined;
    if (entry) { pendingViewportEntries.set(entry, change.isIntersecting); }
  }
  if (document.hidden) { return; }
  pendingViewportEntries.forEach((visible, entry) => { entry.setVisible?.(visible); });
  pendingViewportEntries.clear();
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
  observers.forEach(observer => { recordRangeEntries(observer.takeRecords()); });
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
  if (!arePageListenersAttached || entries.size > 0) { return; }
  arePageListenersAttached = false;
  pendingRangeEntries.clear();
  pendingViewportEntries.clear();
  observers.forEach(observer => observer.disconnect());
  observers.clear();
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
  trackViewport = false,
  measureInitialViewport = false,
  getObservationTarget,
}: {
  ref: RefObject<HTMLElement | null>
  enabled?: boolean
  preloadAheadPx?: number
  releaseBehindPx?: number
  deferInitialMeasurement?: boolean
  trackViewport?: boolean
  measureInitialViewport?: boolean
  getObservationTarget?: (element: HTMLElement) => HTMLElement
}) {
  const reactId = useId();
  const [isInRange, setIsInRange] = useState(false);
  const [hasBeenInRange, setHasBeenInRange] = useState(false);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const anchor = ref.current;
    if (!enabled || !anchor) {
      setIsInRange(false);
      setHasBeenInRange(false);
      setIsVisible(false);
      return;
    }
    const element = getObservationTarget?.(anchor) ?? anchor;
    const id = `${reactId}-${Math.random().toString(36).slice(2)}`;
    const entry: Entry = {
      id,
      isInRange: false,
      setInRange: setIsInRange,
      setRetained: setHasBeenInRange,
      setVisible: trackViewport ? setIsVisible : undefined,
    };
    entries.set(id, entry);
    idsByElement.set(element, id);
    attachPageListeners();
    const observer = getObserver(preloadAheadPx, releaseBehindPx);
    // Grid posters already use native lazy loading. Let the browser measure
    // a newly mounted batch together instead of reading layout for every card.
    if ((!deferInitialMeasurement || !observer) && !document.hidden) {
      setEntryRange(entry, isInPreloadRange(element, preloadAheadPx, releaseBehindPx));
      pruneRetainedEntries();
    }
    observer?.observe(element);
    const viewport = trackViewport ? getViewportObserver() : undefined;
    if (trackViewport && (measureInitialViewport || !viewport)) {
      // A scroll jump can enable an entirely new batch. Give cards already
      // on screen their image immediately while the observer starts tracking.
      setIsVisible(canIntersectViewport(element) && isInPreloadRange(element, 0, 0));
    }
    viewport?.observe(element);

    return () => {
      observer?.unobserve(element);
      viewport?.unobserve(element);
      idsByElement.delete(element);
      entries.delete(id);
      pendingRangeEntries.delete(entry);
      pendingViewportEntries.delete(entry);
      retainedEntries.delete(id);
      detachPageListeners();
    };
  }, [
    deferInitialMeasurement, enabled, getObservationTarget, measureInitialViewport, preloadAheadPx,
    reactId, ref, releaseBehindPx, trackViewport,
  ]);

  return {
    isInRange: enabled && isInRange,
    isVisible: enabled && isVisible,
    shouldLoad: enabled && (isInRange || hasBeenInRange),
  };
}

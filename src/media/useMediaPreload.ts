'use client';

import { RefObject, useEffect, useId, useState } from 'react';

// Images are prepared before they enter the viewport, while previews use their
// stricter lifecycle. One shared observer keeps large grids inexpensive.
const PRELOAD_AHEAD_PX = 700;
const RELEASE_BEHIND_PX = 250;
const ROOT_MARGIN = `${PRELOAD_AHEAD_PX}px 0px ${RELEASE_BEHIND_PX}px 0px`;

type Entry = {
  element: HTMLElement
  isInRange: boolean
  setInRange: (inRange: boolean) => void
}

const entries = new Map<string, Entry>();
const idsByElement = new WeakMap<Element, string>();
let observer: IntersectionObserver | undefined;
let arePageListenersAttached = false;

const isInPreloadRange = (element: HTMLElement) => {
  const { bottom, left, right, top } = element.getBoundingClientRect();
  return bottom > -RELEASE_BEHIND_PX &&
    right > 0 &&
    top < window.innerHeight + PRELOAD_AHEAD_PX &&
    left < window.innerWidth;
};

const setEntryRange = (entry: Entry, isInRange: boolean) => {
  if (entry.isInRange === isInRange) { return; }
  entry.isInRange = isInRange;
  entry.setInRange(isInRange);
};

const refreshRanges = () => {
  const canLoad = !document.hidden;
  entries.forEach(entry => {
    setEntryRange(entry, canLoad && isInPreloadRange(entry.element));
  });
};

const getObserver = () => {
  if (typeof IntersectionObserver === 'undefined') { return undefined; }
  observer ??= new IntersectionObserver(observerEntries => {
    observerEntries.forEach(observerEntry => {
      const id = idsByElement.get(observerEntry.target);
      const entry = id ? entries.get(id) : undefined;
      if (entry) { setEntryRange(entry, observerEntry.isIntersecting); }
    });
  }, { root: null, rootMargin: ROOT_MARGIN, threshold: 0 });
  return observer;
};

const onPageHide = () => {
  entries.forEach(entry => setEntryRange(entry, false));
};

const onPageShow = () => requestAnimationFrame(refreshRanges);

const onVisibilityChange = () => {
  if (document.hidden) { onPageHide(); }
  else { onPageShow(); }
};

const attachPageListeners = () => {
  if (arePageListenersAttached) { return; }
  arePageListenersAttached = true;
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  document.addEventListener('visibilitychange', onVisibilityChange);
};

const detachPageListeners = () => {
  if (!arePageListenersAttached || entries.size > 0) { return; }
  arePageListenersAttached = false;
  window.removeEventListener('pagehide', onPageHide);
  window.removeEventListener('pageshow', onPageShow);
  document.removeEventListener('visibilitychange', onVisibilityChange);
};

export default function useMediaPreload({
  ref,
  enabled = true,
}: {
  ref: RefObject<HTMLElement | null>
  enabled?: boolean
}) {
  const reactId = useId();
  const [isInRange, setIsInRange] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element) {
      setIsInRange(false);
      return;
    }
    const id = `${reactId}-${Math.random().toString(36).slice(2)}`;
    const entry: Entry = {
      element,
      isInRange: false,
      setInRange: setIsInRange,
    };
    entries.set(id, entry);
    idsByElement.set(element, id);
    attachPageListeners();
    setEntryRange(entry, !document.hidden && isInPreloadRange(element));
    getObserver()?.observe(element);

    return () => {
      observer?.unobserve(element);
      idsByElement.delete(element);
      entries.delete(id);
      detachPageListeners();
    };
  }, [enabled, reactId, ref]);

  return enabled && isInRange;
}

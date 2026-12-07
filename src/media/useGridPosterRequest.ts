'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

// Leave room for viewport requests on HTTP/1.1 storage and image origins.
const MAX_BACKGROUND_POSTERS = 4;
const BACKGROUND_BATCH_INTERVAL_MS = 250;
const BACKGROUND_SLOT_TIMEOUT_MS = 4_000;
const VIEWPORT_RECHECK_DISTANCE_PX = 160;
const SCROLL_SAMPLE_WINDOW_MS = BACKGROUND_BATCH_INTERVAL_MS * 2;
export const GRID_POSTER_PRELOAD_AHEAD_PX = 1600;
export const GRID_POSTER_RELEASE_BEHIND_PX = 850;

type PosterRequest = {
  source: string
  tile: HTMLElement
  start: (visible?: boolean) => void
  demote: () => void
  cancel: () => void
  started: boolean
  retryDistance?: number
};

const queued = new Set<PosterRequest>();
const activeBackground = new Map<PosterRequest, number>();
const promotedViewport = new Set<PosterRequest>();
let frame: number | undefined;
let checkViewportOnNextFrame = false;
let nextBatchTimer: number | undefined;
let previousScrollSample: { top: number, time: number } | undefined;
let scrollDirection = 0;
let lastScrollTime = -Infinity;
let areQueueListenersAttached = false;

const hasBackgroundCapacity = () => promotedViewport.size === 0 &&
  nextBatchTimer === undefined &&
  activeBackground.size < MAX_BACKGROUND_POSTERS;

const getPosterBounds = (request: PosterRequest, viewportWidth: number) => {
  const bounds = request.tile.getBoundingClientRect();
  if (bounds.width > 0 && bounds.height > 0 &&
    bounds.left < viewportWidth && bounds.right > 0) { return bounds; }
};

const isWithinPreloadRange = (bounds: DOMRect, height: number) =>
  bounds.bottom > -GRID_POSTER_RELEASE_BEHIND_PX &&
  bounds.top < height + GRID_POSTER_PRELOAD_AHEAD_PX;

const promote = (request: PosterRequest) => {
  promotedViewport.add(request);
  request.start(true);
};

const reserveBackgroundSlot = (request: PosterRequest) => {
  const timeout = window.setTimeout(() => {
    const height = window.innerHeight;
    const bounds = document.hidden ? undefined : getPosterBounds(request, window.innerWidth);
    if (bounds && bounds.bottom > 0 && bounds.top < height) {
      promote(request);
    } else {
      // Park stalled work until the card gets closer. A parked poster can
      // still be promoted directly if a fling puts it in the viewport.
      request.cancel();
      if (bounds && isWithinPreloadRange(bounds, height)) {
        request.retryDistance = Math.max(bounds.top - height, -bounds.bottom) -
          VIEWPORT_RECHECK_DISTANCE_PX;
        queued.add(request);
      }
    }
    releaseBackground(request);
    if (promotedViewport.has(request)) { schedule(true); }
  }, BACKGROUND_SLOT_TIMEOUT_MS);
  activeBackground.set(request, timeout);
};

const returnToBackground = (request: PosterRequest) => {
  if (promotedViewport.size === 0 && activeBackground.size < MAX_BACKGROUND_POSTERS) {
    reserveBackgroundSlot(request);
    request.demote();
  } else {
    request.cancel();
    queued.add(request);
  }
};

const schedule = (checkViewport = false) => {
  const hasWork = queued.size > 0 ||
    (checkViewport && (activeBackground.size > 0 || promotedViewport.size > 0));
  if (document.hidden || !navigator.onLine || !hasWork ||
    (!checkViewport && !hasBackgroundCapacity())) { return; }
  checkViewportOnNextFrame ||= checkViewport;
  if (frame !== undefined) { return; }
  frame = window.requestAnimationFrame(time => {
    frame = undefined;
    const checkActive = checkViewportOnNextFrame;
    checkViewportOnNextFrame = false;
    if (document.hidden || !navigator.onLine) { return; }
    const height = window.innerHeight;
    const viewportWidth = window.innerWidth;
    const scrollTop = window.scrollY;
    if (previousScrollSample && time - previousScrollSample.time <= SCROLL_SAMPLE_WINDOW_MS &&
      scrollTop !== previousScrollSample.top) {
      scrollDirection = Math.sign(scrollTop - previousScrollSample.top);
      lastScrollTime = time;
    }
    previousScrollSample = { top: scrollTop, time };
    const direction = time - lastScrollTime <= SCROLL_SAMPLE_WINDOW_MS ? scrollDirection : 0;
    const behindPenalty = Math.min(320, height / 2);
    if (checkActive) {
      // A poster can already have a low-priority request when a fast scroll
      // exposes it. Promote the existing image before the observer catches up.
      for (const request of activeBackground.keys()) {
        const bounds = getPosterBounds(request, viewportWidth);
        if (bounds && bounds.bottom > 0 && bounds.top < height) {
          promote(request);
          removeBackgroundSlot(request);
        } else if (!bounds || !isWithinPreloadRange(bounds, height)) {
          // A fling can leave all slots occupied by posters a few screens
          // away. Release their image elements and requeue them for later.
          removeBackgroundSlot(request);
          request.cancel();
          queued.add(request);
        }
      }
      for (const request of promotedViewport) {
        const bounds = getPosterBounds(request, viewportWidth);
        if (bounds && bounds.bottom > 0 && bounds.top < height) { continue; }
        promotedViewport.delete(request);
        // After successive flings, unfinished requests from past viewports
        // must share the same budget as other offscreen downloads.
        if (bounds && isWithinPreloadRange(bounds, height)) {
          returnToBackground(request);
        } else {
          request.cancel();
          queued.add(request);
        }
      }
    }
    const mayRankBackground = hasBackgroundCapacity();
    const candidates: { request: PosterRequest, distance: number }[] = [];
    // Prefer nearby cards the user is approaching while keeping a bounded
    // distance penalty so cards on the other side can still warm up.
    for (const request of queued) {
      if (request.retryDistance !== undefined && !checkActive) { continue; }
      const bounds = getPosterBounds(request, viewportWidth);
      // A fling can move queued cards away before the observer reports
      // their exit. Save this batch for the rows that are still nearby.
      if (!bounds || !isWithinPreloadRange(bounds, height)) { continue; }
      const { top, bottom } = bounds;
      const side = top >= height ? 1 : bottom <= 0 ? -1 : 0;
      if (side === 0) {
        // Scroll can outrun the observer callback. Start live viewport
        // posters at high priority without consuming a background slot.
        queued.delete(request);
        promote(request);
        continue;
      }
      const distance = Math.max(top - height, -bottom);
      if (request.retryDistance !== undefined) {
        if (distance > request.retryDistance) { continue; }
        request.retryDistance = undefined;
      }
      // The viewport can still promote posters while all speculative slots
      // are full. Rank offscreen work only when a new request can start.
      if (!mayRankBackground) { continue; }
      const penalty = side === -direction ? behindPenalty : 0;
      candidates.push({ request, distance: distance + penalty });
    }
    if (promotedViewport.size > 0) {
      // Fetch priority alone cannot put a new image ahead of an existing
      // transfer. Give the current viewport the speculative slots too.
      parkBackgroundRequests();
      return;
    }
    const available = hasBackgroundCapacity() ? MAX_BACKGROUND_POSTERS - activeBackground.size : 0;
    if (candidates.length > 1) { candidates.sort((a, b) => a.distance - b.distance); }
    const startCount = Math.min(available, candidates.length);
    for (let index = 0; index < startCount; index++) {
      const { request } = candidates[index];
      queued.delete(request);
      reserveBackgroundSlot(request);
      request.start();
    }
    // A slow download or browser decode must not hold up later rows.
    if (available > 0 && candidates.length > available) {
      nextBatchTimer = window.setTimeout(() => {
        nextBatchTimer = undefined;
        schedule();
      }, BACKGROUND_BATCH_INTERVAL_MS);
    } else { settleEmptyQueue(); }
    // Wait for scroll, resize, or a new observer entry when the queue only
    // contains cards outside the live preload window. Polling cannot help.
  });
};

const removeBackgroundSlot = (request: PosterRequest) => {
  const timeout = activeBackground.get(request);
  if (timeout === undefined) { return false; }
  window.clearTimeout(timeout);
  return activeBackground.delete(request);
};

const releaseBackground = (request: PosterRequest) => {
  if (!removeBackgroundSlot(request)) { return; }
  settleEmptyQueue();
  schedule();
};

const releasePromotion = (request: PosterRequest) => {
  if (!promotedViewport.delete(request)) { return; }
  settleEmptyQueue();
  schedule();
};

const cancelScheduledBatch = () => {
  checkViewportOnNextFrame = false;
  if (frame !== undefined) {
    window.cancelAnimationFrame(frame);
    frame = undefined;
  }
  if (nextBatchTimer !== undefined) {
    window.clearTimeout(nextBatchTimer);
    nextBatchTimer = undefined;
  }
};

const parkBackgroundRequests = () => {
  cancelScheduledBatch();
  // Keep speculative work queued while visible posters need the bandwidth,
  // or while the page is hidden or offline.
  for (const request of activeBackground.keys()) {
    removeBackgroundSlot(request);
    request.cancel();
    queued.add(request);
  }
};

const onVisibilityChange = () => {
  if (document.hidden) { parkBackgroundRequests(); }
  else { schedule(true); }
};

const onOnline = () => {
  // Reconnecting is a new opportunity even if the user has not scrolled.
  for (const request of queued) { request.retryDistance = undefined; }
  schedule(true);
};

const onScroll = (event: Event) => {
  // Scrolls of unrelated menus cannot move the queued cards. Native
  // intersection tracking handles small moves and nested scrollers.
  if (event.target instanceof Element) { return; }
  const moved = Math.abs(window.scrollY - (previousScrollSample?.top ?? -Infinity));
  // While transfers are active, even a small scroll can expose a new row.
  // Once idle, let the observer handle short moves and keep the queue asleep.
  if (moved >= VIEWPORT_RECHECK_DISTANCE_PX ||
      activeBackground.size > 0 || promotedViewport.size > 0) {
    schedule(true);
  }
};

const onResize = () => schedule(true);

const addQueueListeners = () => {
  if (areQueueListenersAttached) { return; }
  areQueueListenersAttached = true;
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', parkBackgroundRequests);
  window.addEventListener('pageshow', onVisibilityChange);
  window.addEventListener('offline', parkBackgroundRequests);
  window.addEventListener('online', onOnline);
  window.addEventListener('scroll', onScroll, { passive: true, capture: true });
  window.addEventListener('resize', onResize, { passive: true });
};

const removeQueueListeners = () => {
  if (!areQueueListenersAttached) { return; }
  areQueueListenersAttached = false;
  document.removeEventListener('visibilitychange', onVisibilityChange);
  window.removeEventListener('pagehide', parkBackgroundRequests);
  window.removeEventListener('pageshow', onVisibilityChange);
  window.removeEventListener('offline', parkBackgroundRequests);
  window.removeEventListener('online', onOnline);
  window.removeEventListener('scroll', onScroll, true);
  window.removeEventListener('resize', onResize);
};

const settleEmptyQueue = () => {
  if (queued.size > 0) { return; }
  if (activeBackground.size > 0 || promotedViewport.size > 0) {
    window.clearTimeout(nextBatchTimer);
    nextBatchTimer = undefined;
    return;
  }
  cancelScheduledBatch();
  removeQueueListeners();
};

const remove = (request: PosterRequest) => {
  if (queued.delete(request)) { settleEmptyQueue(); }
};

export default function useGridPosterRequest({
  source,
  tileRef,
  limited,
  nearby,
  immediate,
  visible = false,
  initiallyRequested = false,
  warm = false,
  pauseBackground = false,
}: {
  source?: string
  tileRef: RefObject<HTMLAnchorElement | null>
  limited: boolean
  nearby: boolean
  immediate: boolean
  visible?: boolean
  initiallyRequested?: boolean
  warm?: boolean
  pauseBackground?: boolean
}) {
  const requestRef = useRef<PosterRequest | undefined>(undefined);
  const settledSourceRef = useRef<string | undefined>(undefined);
  const initialSource = useRef(initiallyRequested ? source : undefined);
  const [startedPoster, setStartedPoster] = useState<{ source: string, visible: boolean } | undefined>(
    () => initiallyRequested && source ? { source, visible: false } : undefined,
  );

  useEffect(() => {
    const anchor = tileRef.current;
    if (!limited || !source || !anchor) { return; }
    const tile = anchor.closest<HTMLElement>('[data-media-smart-preview-card]')?.parentElement ?? anchor;
    const adopted = initiallyRequested && initialSource.current === source;
    const request: PosterRequest = {
      source,
      tile,
      started: adopted,
      start: (visible = false) => {
        request.started = true;
        setStartedPoster({ source, visible });
      },
      demote: () => setStartedPoster(poster => poster?.source === source && poster.visible
        ? { ...poster, visible: false } : poster),
      cancel: () => {
        request.started = false;
        setStartedPoster(poster => poster?.source === source ? undefined : poster);
      },
    };
    requestRef.current = request;
    if (adopted && settledSourceRef.current !== source) {
      // Images in the server HTML can already be transferring when the
      // scheduler starts. Adopt them so a scroll can release their slots too.
      const bounds = getPosterBounds(request, window.innerWidth);
      const height = window.innerHeight;
      if (bounds && bounds.bottom > 0 && bounds.top < height) {
        addQueueListeners();
        promote(request);
        parkBackgroundRequests();
      } else if (bounds && isWithinPreloadRange(bounds, height) &&
          !document.hidden && navigator.onLine && promotedViewport.size === 0) {
        addQueueListeners();
        returnToBackground(request);
      } else if (bounds) {
        request.cancel();
      }
    }
    return () => {
      releasePromotion(request);
      remove(request);
      releaseBackground(request);
      requestRef.current = undefined;
    };
  }, [initiallyRequested, limited, source, tileRef]);

  useEffect(() => {
    const request = requestRef.current;
    if (!request) { return; }
    if ((visible || (!request.started && !nearby)) && settledSourceRef.current !== request.source &&
        !promotedViewport.has(request)) {
      // A newly mounted batch can already be on screen before either
      // observer reports its position. Always confirm the live viewport
      // before letting it interrupt warmup.
      const bounds = getPosterBounds(request, window.innerWidth);
      if (bounds && bounds.bottom > 0 && bounds.top < window.innerHeight) {
        addQueueListeners();
        queued.delete(request);
        removeBackgroundSlot(request);
        promote(request);
        parkBackgroundRequests();
        schedule(true);
        return;
      }
    }
    if (immediate) {
      if (!request.started) { request.start(); }
      remove(request);
      releaseBackground(request);
      if (promotedViewport.has(request)) { schedule(true); }
    } else if (promotedViewport.has(request)) {
      schedule(true);
    } else if (visible && !request.started) {
      // A card can enter view before its layout is available to this effect.
      // Check again with the other cards before opening any background slots.
      addQueueListeners();
      queued.add(request);
      schedule(true);
    } else if (!nearby || pauseBackground) {
      remove(request);
      request.retryDistance = undefined;
      // A poster promoted while visible no longer occupies a background slot,
      // but it can still be downloading when a fling takes it out of range.
      if (request.started && settledSourceRef.current !== request.source) {
        request.cancel();
        releasePromotion(request);
        releaseBackground(request);
      }
    } else if (!request.started) {
      addQueueListeners();
      if (warm && hasBackgroundCapacity() && !document.hidden && navigator.onLine) {
        queued.delete(request);
        reserveBackgroundSlot(request);
        request.start();
      } else {
        queued.add(request);
        // Another image may still be pending. New cards must be checked
        // against the current viewport even while warmup is blocked.
        schedule(true);
      }
    } else if (settledSourceRef.current !== request.source && !activeBackground.has(request)) {
      // The viewport observer can start an image directly. It joins the
      // bounded background work once it leaves view.
      addQueueListeners();
      if (!document.hidden && navigator.onLine) {
        returnToBackground(request);
        if (queued.has(request)) { schedule(true); }
      } else {
        request.cancel();
        queued.add(request);
      }
    }
  }, [immediate, limited, nearby, pauseBackground, source, visible, warm]);

  const onPosterSettled = useCallback((failed = false) => {
    const request = requestRef.current;
    if (!source || (request && request.source !== source)) { return; }
    // An error event can arrive before the browser's offline event.
    if (failed && !navigator.onLine) {
      if (request && removeBackgroundSlot(request)) {
        request.cancel();
        queued.add(request);
      }
      if (request) { releasePromotion(request); }
      return;
    }
    // A cached image can report readiness before the queue effect registers.
    settledSourceRef.current = source;
    if (!request) { return; }
    releaseBackground(request);
    releasePromotion(request);
    request.demote();
  }, [source]);
  const onPosterReady = useCallback(() => onPosterSettled(), [onPosterSettled]);
  const onPosterError = useCallback(() => onPosterSettled(true), [onPosterSettled]);
  const hasStarted = startedPoster?.source === source;
  return {
    canRequestPoster: !limited || immediate || hasStarted,
    prioritizePoster: hasStarted && Boolean(startedPoster?.visible),
    onPosterSettled: onPosterReady,
    onPosterError,
  };
}

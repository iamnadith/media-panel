'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';

const BACKGROUND_POSTERS_PER_BATCH = 6;
const BACKGROUND_BATCH_INTERVAL_MS = 250;
const SCROLL_SAMPLE_WINDOW_MS = BACKGROUND_BATCH_INTERVAL_MS * 2;
export const GRID_POSTER_PRELOAD_AHEAD_PX = 1600;
export const GRID_POSTER_RELEASE_BEHIND_PX = 850;

type PosterRequest = {
  tile: HTMLElement
  start: () => void
  started: boolean
};

const queued = new Set<PosterRequest>();
let frame: number | undefined;
let nextBatchTimer: number | undefined;
let previousScrollSample: { top: number, time: number } | undefined;
let scrollDirection = 0;
let lastScrollTime = -Infinity;

const schedule = () => {
  if (document.hidden || frame !== undefined || nextBatchTimer !== undefined ||
    queued.size === 0) { return; }
  frame = window.requestAnimationFrame(time => {
    frame = undefined;
    if (document.hidden) { return; }
    const height = window.innerHeight;
    const scrollTop = window.scrollY;
    if (previousScrollSample && time - previousScrollSample.time <= SCROLL_SAMPLE_WINDOW_MS &&
      scrollTop !== previousScrollSample.top) {
      scrollDirection = Math.sign(scrollTop - previousScrollSample.top);
      lastScrollTime = time;
    }
    previousScrollSample = { top: scrollTop, time };
    const direction = time - lastScrollTime <= SCROLL_SAMPLE_WINDOW_MS ? scrollDirection : 0;
    const behindPenalty = Math.min(320, height / 2);
    // Prefer nearby cards the user is approaching while keeping a bounded
    // distance penalty so cards on the other side can still warm up.
    const candidates = [...queued].flatMap(request => {
      const { top, bottom, left, right } = request.tile.getBoundingClientRect();
      // A fling can move queued cards away before the observer reports
      // their exit. Save this batch for the rows that are still nearby.
      if (bottom <= -GRID_POSTER_RELEASE_BEHIND_PX ||
          top >= height + GRID_POSTER_PRELOAD_AHEAD_PX ||
          left >= window.innerWidth || right <= 0) { return []; }
      const side = top >= height ? 1 : bottom <= 0 ? -1 : 0;
      const penalty = side !== 0 && side === -direction ? behindPenalty : 0;
      return [{ request, distance: Math.max(top - height, -bottom, 0) + penalty }];
    });
    candidates.sort((a, b) => a.distance - b.distance);
    for (const { request } of candidates.slice(0, BACKGROUND_POSTERS_PER_BATCH)) {
      queued.delete(request);
      request.start();
    }
    // A slow download or browser decode must not hold up later rows.
    if (queued.size > 0) {
      nextBatchTimer = window.setTimeout(() => {
        nextBatchTimer = undefined;
        schedule();
      }, BACKGROUND_BATCH_INTERVAL_MS);
    } else {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
  });
};

const cancelScheduledBatch = () => {
  if (frame !== undefined) {
    window.cancelAnimationFrame(frame);
    frame = undefined;
  }
  if (nextBatchTimer !== undefined) {
    window.clearTimeout(nextBatchTimer);
    nextBatchTimer = undefined;
  }
};

const onVisibilityChange = () => {
  if (document.hidden) { cancelScheduledBatch(); }
  else { schedule(); }
};

const remove = (request: PosterRequest) => {
  queued.delete(request);
  if (queued.size > 0) { return; }
  cancelScheduledBatch();
  document.removeEventListener('visibilitychange', onVisibilityChange);
};

export default function useGridPosterRequest({
  source,
  tileRef,
  limited,
  nearby,
  immediate,
}: {
  source?: string
  tileRef: RefObject<HTMLAnchorElement | null>
  limited: boolean
  nearby: boolean
  immediate: boolean
}) {
  const requestRef = useRef<PosterRequest | undefined>(undefined);
  const [startedSource, setStartedSource] = useState<string>();

  useEffect(() => {
    const anchor = tileRef.current;
    if (!limited || !source || !anchor) { return; }
    const tile = anchor.closest<HTMLElement>('[data-media-smart-preview-card]')?.parentElement ?? anchor;
    const request: PosterRequest = {
      tile,
      started: false,
      start: () => {
        request.started = true;
        setStartedSource(source);
      },
    };
    requestRef.current = request;
    return () => {
      remove(request);
      requestRef.current = undefined;
    };
  }, [limited, source, tileRef]);

  useEffect(() => {
    const request = requestRef.current;
    if (!request) { return; }
    if (immediate) {
      if (!request.started) { request.start(); }
      remove(request);
    } else if (!request.started && nearby) {
      if (queued.size === 0) {
        document.addEventListener('visibilitychange', onVisibilityChange);
      }
      queued.add(request);
      schedule();
    } else if (!request.started) {
      remove(request);
    }
  }, [immediate, limited, nearby, source]);

  return !limited || immediate || startedSource === source;
}

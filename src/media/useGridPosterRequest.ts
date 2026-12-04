'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';

const BACKGROUND_POSTERS_PER_BATCH = 6;
const BACKGROUND_BATCH_INTERVAL_MS = 250;

type PosterRequest = {
  tile: HTMLElement
  start: () => void
  started: boolean
};

const queued = new Set<PosterRequest>();
let frame: number | undefined;
let nextBatchTimer: number | undefined;

const schedule = () => {
  if (frame !== undefined || nextBatchTimer !== undefined || queued.size === 0) { return; }
  frame = window.requestAnimationFrame(() => {
    frame = undefined;
    const height = window.innerHeight;
    // Allocate the next slots to the closest rows on either side of the
    // viewport. Measure each outer tile once to avoid repeated layout reads.
    const candidates = [...queued].map(request => {
      const { top, bottom } = request.tile.getBoundingClientRect();
      return { request, distance: Math.max(top - height, -bottom, 0) };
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
    }
  });
};

const remove = (request: PosterRequest) => {
  queued.delete(request);
  if (queued.size > 0) { return; }
  if (frame !== undefined) {
    window.cancelAnimationFrame(frame);
    frame = undefined;
  }
  if (nextBatchTimer !== undefined) {
    window.clearTimeout(nextBatchTimer);
    nextBatchTimer = undefined;
  }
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
      queued.add(request);
      schedule();
    } else if (!request.started) {
      remove(request);
    }
  }, [immediate, limited, nearby, source]);

  return !limited || immediate || startedSource === source;
}

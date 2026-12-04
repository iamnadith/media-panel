'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

const MAX_BACKGROUND_POSTERS = 6;
const BACKGROUND_SLOT_TIMEOUT_MS = 10_000;

type PosterRequest = {
  tile: HTMLElement
  start: () => void
  started: boolean
  timeout?: number
};

const queued = new Set<PosterRequest>();
const loading = new Set<PosterRequest>();
let frame: number | undefined;

const schedule = () => {
  if (frame !== undefined || queued.size === 0 ||
    loading.size >= MAX_BACKGROUND_POSTERS) { return; }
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
    for (const { request } of candidates) {
      if (loading.size >= MAX_BACKGROUND_POSTERS) { break; }
      queued.delete(request);
      loading.add(request);
      request.timeout = window.setTimeout(() => finish(request), BACKGROUND_SLOT_TIMEOUT_MS);
      request.start();
    }
  });
};

const finish = (request: PosterRequest) => {
  queued.delete(request);
  if (loading.delete(request)) { window.clearTimeout(request.timeout); }
  if (queued.size === 0 && frame !== undefined) {
    window.cancelAnimationFrame(frame);
    frame = undefined;
  }
  schedule();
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
      finish(request);
      requestRef.current = undefined;
    };
  }, [limited, source, tileRef]);

  useEffect(() => {
    const request = requestRef.current;
    if (!request) { return; }
    if (immediate) {
      if (!request.started) { request.start(); }
      finish(request);
    } else if (!request.started && nearby) {
      queued.add(request);
      schedule();
    } else if (!request.started) {
      finish(request);
    }
  }, [immediate, limited, nearby, source]);

  const onSettled = useCallback(() => {
    if (requestRef.current) { finish(requestRef.current); }
  }, []);
  return { canRequest: !limited || immediate || startedSource === source, onSettled };
}

'use client';

import { RefObject, useEffect, useId, useRef, useState } from 'react';

type DeviceCapabilities = {
  reducedMotion: boolean
  saveData: boolean
  deviceMemory?: number
  hardwareConcurrency?: number
  isMobile?: boolean
}

type PreviewEntry = {
  element: HTMLElement
  enabled: boolean
  preloadEnabled: boolean
  requiresCapableDevice: boolean
  preloadUrl?: string
  isPreloaded: boolean
  intersectionRatio: number
  isActive: boolean
  setActive: (active: boolean) => void
}

type NavigatorWithCapabilities = Navigator & {
  deviceMemory?: number
  connection?: { saveData?: boolean }
}

const entries = new Map<string, PreviewEntry>();
const idsByElement = new WeakMap<Element, string>();
const previewWarmups = new Map<
  string,
  { video: HTMLVideoElement, count: number }
>();
let observer: IntersectionObserver | undefined;
let areGlobalListenersAttached = false;
let reducedMotionQuery: MediaQueryList | undefined;
let coarsePointerQuery: MediaQueryList | undefined;
let visibilityRefreshFrame: number | undefined;
let isFullVideoPlaybackActive = false;
// This only warms the network cache. The actual <video> remains strictly
// viewport-mounted, so decoder and playback resources are still released on
// exit.
const PREVIEW_PRELOAD_AHEAD_PX = 1200;
const MAX_WARM_DESKTOP_PREVIEWS = 6;
const MAX_WARM_MOBILE_PREVIEWS = 2;

const getReducedMotionQuery = () =>
  reducedMotionQuery ??= window.matchMedia('(prefers-reduced-motion: reduce)');

const getCoarsePointerQuery = () =>
  coarsePointerQuery ??= window.matchMedia('(pointer: coarse)');

export const canAutoplayGeneratedVideoPreview = ({
  reducedMotion,
  saveData,
}: DeviceCapabilities) => !reducedMotion && !saveData;

export const canAutoplayLargeVideoPreview = ({
  reducedMotion,
  saveData,
  deviceMemory,
  hardwareConcurrency,
  isMobile,
}: DeviceCapabilities) =>
  !reducedMotion &&
  !saveData &&
  !isMobile &&
  // Only block when the browser exposes memory info AND it's too low.
  // Many browsers (Firefox, Safari) don't expose deviceMemory at all —
  // treat unknown as capable rather than blocking.
  (deviceMemory === undefined || deviceMemory >= 4) &&
  (hardwareConcurrency === undefined || hardwareConcurrency >= 4);

const getCurrentDeviceCapabilities = (): DeviceCapabilities => {
  const navigatorWithCapabilities = navigator as NavigatorWithCapabilities;
  return {
    reducedMotion: getReducedMotionQuery().matches,
    saveData: Boolean(navigatorWithCapabilities.connection?.saveData),
    deviceMemory: navigatorWithCapabilities.deviceMemory,
    hardwareConcurrency: navigator.hardwareConcurrency,
    isMobile: getCoarsePointerQuery().matches ||
      window.innerWidth < 768,
  };
};

const isInPreviewPreloadRange = (element: HTMLElement) => {
  const { bottom, left, right, top } = element.getBoundingClientRect();
  return bottom > -PREVIEW_PRELOAD_AHEAD_PX &&
    right > 0 &&
    top < window.innerHeight + PREVIEW_PRELOAD_AHEAD_PX &&
    left < window.innerWidth;
};

const addPreviewPreload = (entry: PreviewEntry) => {
  if (!entry.preloadUrl || entry.isPreloaded) { return; }
  let warmup = previewWarmups.get(entry.preloadUrl);
  if (!warmup) {
    const video = document.createElement('video');
    video.dataset.mediaPreviewWarmup = 'true';
    video.style.display = 'none';
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.disablePictureInPicture = true;
    video.src = entry.preloadUrl;
    document.body.appendChild(video);
    try { video.load(); } catch {}
    warmup = { video, count: 0 };
    previewWarmups.set(entry.preloadUrl, warmup);
  }
  warmup.count += 1;
  entry.isPreloaded = true;
};

const removePreviewPreload = (entry: PreviewEntry) => {
  if (!entry.preloadUrl || !entry.isPreloaded) { return; }
  const warmup = previewWarmups.get(entry.preloadUrl);
  if (warmup) {
    warmup.count -= 1;
    if (warmup.count <= 0) {
      warmup.video.pause();
      warmup.video.removeAttribute('src');
      try { warmup.video.load(); } catch {}
      warmup.video.remove();
      previewWarmups.delete(entry.preloadUrl);
    }
  }
  entry.isPreloaded = false;
};

const updateActivePreviews = () => {
  const capabilities = typeof window !== 'undefined'
    ? getCurrentDeviceCapabilities()
    : undefined;
  const allowGeneratedVideoPreview = capabilities
    ? canAutoplayGeneratedVideoPreview(capabilities)
    : false;
  const allowLargeVideoPreview = capabilities
    ? canAutoplayLargeVideoPreview(capabilities)
    : false;
  if (
    !capabilities ||
    document.hidden ||
    !allowGeneratedVideoPreview
  ) {
    entries.forEach(entry => {
      removePreviewPreload(entry);
      if (entry.isActive) {
        entry.isActive = false;
        entry.setActive(false);
      }
    });
    return;
  }
  const viewportCenter = window.innerHeight / 2;
  const warmEntries = new Set([...entries.values()]
    .filter(entry => entry.preloadEnabled &&
      !isFullVideoPlaybackActive &&
      isInPreviewPreloadRange(entry.element))
    .sort((a, b) => {
      const aRect = a.element.getBoundingClientRect();
      const bRect = b.element.getBoundingClientRect();
      const aCenter = aRect.top + aRect.height / 2;
      const bCenter = bRect.top + bRect.height / 2;
      return Math.abs(aCenter - viewportCenter) -
        Math.abs(bCenter - viewportCenter);
    })
    .slice(0, capabilities.isMobile
      ? MAX_WARM_MOBILE_PREVIEWS
      : MAX_WARM_DESKTOP_PREVIEWS));
  entries.forEach(entry => {
    const shouldPreload = warmEntries.has(entry);
    if (shouldPreload) { addPreviewPreload(entry); }
    else { removePreviewPreload(entry); }
    const shouldBeActive = entry.enabled &&
      entry.intersectionRatio > 0 &&
      !isFullVideoPlaybackActive &&
      (!entry.requiresCapableDevice || allowLargeVideoPreview);
    if (entry.isActive !== shouldBeActive) {
      entry.isActive = shouldBeActive;
      entry.setActive(shouldBeActive);
    }
  });
};

const getObserver = () => {
  if (typeof IntersectionObserver === 'undefined') { return undefined; }
  observer ??= new IntersectionObserver(observerEntries => {
    observerEntries.forEach(observerEntry => {
      const id = idsByElement.get(observerEntry.target);
      const entry = id ? entries.get(id) : undefined;
      if (entry) {
        entry.intersectionRatio = observerEntry.isIntersecting
          ? observerEntry.intersectionRatio
          : 0;
      }
    });
    updateActivePreviews();
  }, {
    root: null,
    threshold: 0,
  });
  return observer;
};

const isInViewport = (element: HTMLElement) => {
  const { bottom, left, right, top } = element.getBoundingClientRect();
  return bottom > 0 &&
    right > 0 &&
    top < window.innerHeight &&
    left < window.innerWidth;
};

const refreshViewportIntersections = () => {
  entries.forEach(entry => {
    entry.intersectionRatio = isInViewport(entry.element) ? 1 : 0;
  });
  updateActivePreviews();
};

const scheduleViewportRefresh = () => {
  if (visibilityRefreshFrame !== undefined) { return; }
  visibilityRefreshFrame = window.requestAnimationFrame(() => {
    visibilityRefreshFrame = undefined;
    refreshViewportIntersections();
  });
};

const onVisibilityOrCapabilityChange = () => updateActivePreviews();

const onPageHide = () => {
  entries.forEach(entry => {
    if (entry.isActive) {
      entry.isActive = false;
      entry.setActive(false);
    }
  });
};

const onPageShow = () => scheduleViewportRefresh();

export const setFullVideoPlaybackActive = (isActive: boolean) => {
  if (isFullVideoPlaybackActive === isActive) { return; }
  isFullVideoPlaybackActive = isActive;
  updateActivePreviews();
};

const addMediaQueryListener = (query: MediaQueryList) => {
  if (query.addEventListener) {
    query.addEventListener('change', onVisibilityOrCapabilityChange);
  } else {
    query.addListener(onVisibilityOrCapabilityChange);
  }
};

const removeMediaQueryListener = (query?: MediaQueryList) => {
  if (!query) { return; }
  if (query.removeEventListener) {
    query.removeEventListener('change', onVisibilityOrCapabilityChange);
  } else {
    query.removeListener(onVisibilityOrCapabilityChange);
  }
};

const attachGlobalListeners = () => {
  if (areGlobalListenersAttached) { return; }
  areGlobalListenersAttached = true;
  window.addEventListener('resize', scheduleViewportRefresh, {
    passive: true,
  });
  window.addEventListener('scroll', scheduleViewportRefresh, {
    passive: true,
    capture: true,
  });
  document.addEventListener('visibilitychange', onVisibilityOrCapabilityChange);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  addMediaQueryListener(getReducedMotionQuery());
  addMediaQueryListener(getCoarsePointerQuery());
};

const detachGlobalListeners = () => {
  if (!areGlobalListenersAttached || entries.size > 0) { return; }
  areGlobalListenersAttached = false;
  window.removeEventListener('resize', scheduleViewportRefresh);
  window.removeEventListener('scroll', scheduleViewportRefresh, true);
  document.removeEventListener(
    'visibilitychange',
    onVisibilityOrCapabilityChange,
  );
  window.removeEventListener('pagehide', onPageHide);
  window.removeEventListener('pageshow', onPageShow);
  removeMediaQueryListener(reducedMotionQuery);
  removeMediaQueryListener(coarsePointerQuery);
};

export default function useVideoPreviewLifecycle({
  ref,
  enabled,
  preloadEnabled = false,
  requiresCapableDevice = false,
  preloadUrl,
}: {
  ref: RefObject<HTMLElement | null>
  enabled: boolean
  preloadEnabled?: boolean
  requiresCapableDevice?: boolean
  preloadUrl?: string
}) {
  const reactId = useId();
  const activationKey = requiresCapableDevice ? 'capable' : 'standard';
  const [previewState, setPreviewState] = useState<{
    activeKey?: string
    exitingKey?: string
    activationId: number
  }>({ activationId: 0 });
  const exitFrame = useRef<number | undefined>(undefined);

  useEffect(() => {
    const element = ref.current;
    if (!element || (!enabled && !preloadEnabled)) { return; }
    const id = `${reactId}-${Math.random().toString(36).slice(2)}`;
    const entry: PreviewEntry = {
      element,
      enabled,
      preloadEnabled,
      requiresCapableDevice,
      preloadUrl,
      isPreloaded: false,
      intersectionRatio: 0,
      isActive: false,
      setActive: active => {
        if (active) {
          if (exitFrame.current !== undefined) {
            cancelAnimationFrame(exitFrame.current);
            exitFrame.current = undefined;
          }
          setPreviewState(state => ({
            activeKey: activationKey,
            activationId: state.activationId + 1,
          }));
          return;
        }
        // Insert the poster in this render, then remove the video on the next
        // frame. This prevents a blank frame as previews leave the viewport.
        setPreviewState(state => ({
          exitingKey: activationKey,
          activationId: state.activationId,
        }));
        exitFrame.current = requestAnimationFrame(() => {
          exitFrame.current = undefined;
          setPreviewState(state => state.exitingKey === activationKey
            ? { activationId: state.activationId }
            : state);
        });
      },
    };
    entries.set(id, entry);
    idsByElement.set(element, id);
    attachGlobalListeners();
    // IntersectionObserver callbacks are asynchronous. Set the initial state
    // synchronously so visible full-list cards can mount their previews on the
    // first paint instead of waiting for a later scroll or observer callback.
    entry.intersectionRatio = isInViewport(element) ? 1 : 0;
    updateActivePreviews();
    getObserver()?.observe(element);
    scheduleViewportRefresh();

    return () => {
      if (exitFrame.current !== undefined) {
        cancelAnimationFrame(exitFrame.current);
      }
      removePreviewPreload(entry);
      if (entry.isActive) { entry.setActive(false); }
      observer?.unobserve(element);
      idsByElement.delete(element);
      entries.delete(id);
      detachGlobalListeners();
      updateActivePreviews();
    };
  }, [
    activationKey,
    enabled,
    preloadEnabled,
    preloadUrl,
    reactId,
    ref,
    requiresCapableDevice,
  ]);

  return {
    isActive: enabled && previewState.activeKey === activationKey,
    isExiting: enabled && previewState.exitingKey === activationKey,
    activationId: previewState.activationId,
  };
}

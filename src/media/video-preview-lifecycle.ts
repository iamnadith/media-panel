'use client';

import {
  RefObject,
  startTransition,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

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
  preloadAheadPx: number
  mountOnlyWhenVisible: boolean
  requiresCapableDevice: boolean
  activeGroupId?: string
  sequenceStartup: boolean
  startupPriority: boolean
  isPrepared: boolean
  preloadUrl?: string
  isMounted: boolean
  isInPreloadRange: boolean
  intersectionRatio: number
  isActive: boolean
  isPlaybackRequested: boolean
  setMounted: (mounted: boolean) => void
  setActive: (active: boolean, immediate?: boolean) => void
  setPlaybackRequested: (requested: boolean) => void
}

type NavigatorWithCapabilities = Navigator & {
  deviceMemory?: number
  connection?: Partial<EventTarget> & { saveData?: boolean }
}

const entries = new Map<string, PreviewEntry>();
const nearbyEntries = new Set<PreviewEntry>();
const mountedEntries = new Set<PreviewEntry>();

const syncNearbyEntry = (entry: PreviewEntry) => {
  if (entry.intersectionRatio > 0 || (entry.preloadEnabled && entry.isInPreloadRange)) {
    nearbyEntries.add(entry);
  } else {
    nearbyEntries.delete(entry);
  }
};
const idsByElement = new WeakMap<Element, string>();
let observer: IntersectionObserver | undefined;
const preloadObservers = new Map<number, IntersectionObserver>();
let areGlobalListenersAttached = false;
let reducedMotionQuery: MediaQueryList | undefined;
let coarsePointerQuery: MediaQueryList | undefined;
let visibilityRefreshFrame: number | undefined;
let activePreviewUpdateFrame: number | undefined;
let isFullVideoPlaybackActive = false;
// Mount the real card video shortly before it enters the viewport. Reusing the
// same element avoids a second request/decoder startup when it becomes visible.
const PREVIEW_PRELOAD_AHEAD_PX = 2400;
const MAX_WARM_DESKTOP_PREVIEWS = 6;
const MAX_WARM_MOBILE_PREVIEWS = 2;
const PREVIEW_STARTUP_CONCURRENCY = 5;

type PreviewGeometryCache = Map<HTMLElement, DOMRect>;

// Reuse each card's geometry during one refresh. The visibility and warm-up
// passes need the same measurements, so reading them once avoids duplicate
// layout work without changing any lifecycle decisions.
const getPreviewRect = (
  element: HTMLElement,
  geometryCache: PreviewGeometryCache,
) => {
  const cached = geometryCache.get(element);
  if (cached) { return cached; }
  const rect = element.getBoundingClientRect();
  geometryCache.set(element, rect);
  return rect;
};

const getReducedMotionQuery = () =>
  reducedMotionQuery ??= typeof window === 'undefined'
    ? undefined
    : window.matchMedia?.('(prefers-reduced-motion: reduce)');

const subscribeToMediaQuery = (query: MediaQueryList | undefined, callback: () => void) => {
  if (!query) { return () => {}; }
  if (query.addEventListener) {
    query.addEventListener('change', callback);
    return () => query.removeEventListener('change', callback);
  }
  query.addListener?.(callback);
  return () => query.removeListener?.(callback);
};

const subscribeToNothing = () => () => {};
const getConnection = () => typeof navigator === 'undefined'
  ? undefined
  : (navigator as NavigatorWithCapabilities).connection;
const subscribeToPreviewPreferences = (callback: () => void) => {
  const unsubscribeMotion = subscribeToMediaQuery(getReducedMotionQuery(), callback);
  const connection = getConnection();
  connection?.addEventListener?.('change', callback);
  return () => {
    unsubscribeMotion();
    connection?.removeEventListener?.('change', callback);
  };
};
const allowPriorityPreview = () => canAutoplayGeneratedVideoPreview({
  reducedMotion: Boolean(getReducedMotionQuery()?.matches),
  saveData: Boolean(getConnection()?.saveData),
});
const denyPreview = () => false;

// Browser motion and connection settings are unknown on the server. Wait for
// the client snapshot before enabling priority video previews.
export const usePriorityVideoPreviewAllowed = (enabled: boolean) =>
  useSyncExternalStore(
    enabled ? subscribeToPreviewPreferences : subscribeToNothing,
    enabled ? allowPriorityPreview : denyPreview,
    denyPreview,
  );

const getCoarsePointerQuery = () =>
  coarsePointerQuery ??= typeof window === 'undefined'
    ? undefined
    : window.matchMedia?.('(pointer: coarse)');

const subscribeToCoarsePointer = (callback: () => void) =>
  subscribeToMediaQuery(getCoarsePointerQuery(), callback);
const allowIdleGridPreviews = () => !getCoarsePointerQuery()?.matches;

// Wait for the browser to identify the primary pointer before warming
// videos in an unselected Smart grid.
export const useIdleGridPreviewsAllowed = (enabled: boolean) =>
  useSyncExternalStore(
    enabled ? subscribeToCoarsePointer : subscribeToNothing,
    enabled ? allowIdleGridPreviews : denyPreview,
    denyPreview,
  );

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

export const getPreviewStartupConcurrency = (
  _capabilities: DeviceCapabilities,
) => PREVIEW_STARTUP_CONCURRENCY;

export const shouldSuspendVideoPreviews = ({
  isMainVideoActuallyPlaying,
  isVideoFullscreen,
}: {
  isMainVideoActuallyPlaying: boolean
  isVideoFullscreen: boolean
}) => isMainVideoActuallyPlaying && isVideoFullscreen;

const getCurrentDeviceCapabilities = (): DeviceCapabilities => {
  const navigatorWithCapabilities = navigator as NavigatorWithCapabilities;
  return {
    reducedMotion: Boolean(getReducedMotionQuery()?.matches),
    saveData: Boolean(getConnection()?.saveData),
    deviceMemory: navigatorWithCapabilities.deviceMemory,
    hardwareConcurrency: navigator.hardwareConcurrency,
    isMobile: getCoarsePointerQuery()?.matches ||
      window.innerWidth < 768,
  };
};

const isInPreviewPreloadRange = (
  element: HTMLElement,
  preloadAheadPx: number,
  geometryCache: PreviewGeometryCache,
) => {
  const { bottom, left, right, top } = getPreviewRect(element, geometryCache);
  return bottom > -preloadAheadPx &&
    right > 0 &&
    top < window.innerHeight + preloadAheadPx &&
    left < window.innerWidth;
};

const setPreviewMounted = (entry: PreviewEntry, mounted: boolean) => {
  if (entry.isMounted === mounted) { return; }
  entry.isMounted = mounted;
  if (mounted) { mountedEntries.add(entry); }
  else { mountedEntries.delete(entry); }
  entry.setMounted(mounted);
};

const requestPreviewPlayback = (entry: PreviewEntry, requested: boolean) => {
  if (entry.isPlaybackRequested === requested) { return; }
  entry.isPlaybackRequested = requested;
  entry.setPlaybackRequested(requested);
};

const updateActivePreviews = (
  geometryCache: PreviewGeometryCache = new Map(),
) => {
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
    mountedEntries.forEach(entry => {
      entry.isPrepared = false;
      requestPreviewPlayback(entry, false);
      setPreviewMounted(entry, false);
      if (entry.isActive) {
        entry.isActive = false;
        entry.setActive(false, true);
      }
    });
    return;
  }
  const viewportCenter = window.innerHeight / 2;
  const canActivate = (entry: PreviewEntry) => entry.enabled &&
    entry.intersectionRatio > 0 &&
    !isFullVideoPlaybackActive &&
    (!entry.requiresCapableDevice || allowLargeVideoPreview);
  const sequenceMountedEntries = new Set<PreviewEntry>();
  const sequenceActiveEntries = new Set<PreviewEntry>();
  const sequenceGroups = new Map<string, PreviewEntry[]>();
  nearbyEntries.forEach(entry => {
    if (!entry.sequenceStartup || !entry.activeGroupId || !canActivate(entry)) {
      return;
    }
    let group = sequenceGroups.get(entry.activeGroupId);
    if (!group) {
      group = [];
      sequenceGroups.set(entry.activeGroupId, group);
    }
    if (entry.isPrepared) {
      sequenceMountedEntries.add(entry);
      sequenceActiveEntries.add(entry);
    } else {
      group.push(entry);
    }
  });
  // There may be several MediaGrid instances on an infinite page. Apply one
  // device-wide startup budget across all of them; prepared previews keep
  // playing while the next bounded batch decodes.
  const orderedPreparationCandidates = Array.from(sequenceGroups.values()).flat().sort((a, b) => {
    if (a.startupPriority !== b.startupPriority) {
      return a.startupPriority ? -1 : 1;
    }
    const aRect = getPreviewRect(a.element, geometryCache);
    const bRect = getPreviewRect(b.element, geometryCache);
    return aRect.top - bRect.top || aRect.left - bRect.left;
  });
  // The interacted card sorts first, then the remaining startup slots follow
  // visual order. Keep one device-wide budget across infinite grid batches.
  const startupBudget = getPreviewStartupConcurrency(capabilities);
  const nextGlobalPreparations = orderedPreparationCandidates.slice(0, startupBudget);
  nextGlobalPreparations.forEach(entry => sequenceMountedEntries.add(entry));
  // Keep the warm pool small and give visible previews first use of the
  // decoder slots. Reuse any warmed card when its row becomes active.
  const gridWarmSlots = Math.min(
    capabilities.isMobile ? 1 : 2,
    startupBudget - nextGlobalPreparations.length,
  );
  const warmCandidates = [...nearbyEntries]
    .filter(entry => (!entry.sequenceStartup || gridWarmSlots > 0) &&
      entry.preloadEnabled &&
      !entry.mountOnlyWhenVisible &&
      Boolean(entry.preloadUrl) &&
      !isFullVideoPlaybackActive &&
      !canActivate(entry) &&
      entry.isInPreloadRange)
    .sort((a, b) => {
      if (a.startupPriority !== b.startupPriority) {
        return a.startupPriority ? -1 : 1;
      }
      const aRect = getPreviewRect(a.element, geometryCache);
      const bRect = getPreviewRect(b.element, geometryCache);
      const aCenter = aRect.top + aRect.height / 2;
      const bCenter = bRect.top + bRect.height / 2;
      return Math.abs(aCenter - viewportCenter) -
        Math.abs(bCenter - viewportCenter);
    });
  const warmEntries = new Set(warmCandidates
    .filter(entry => !entry.sequenceStartup)
    .slice(0, capabilities.isMobile
      ? MAX_WARM_MOBILE_PREVIEWS
      : MAX_WARM_DESKTOP_PREVIEWS));
  warmCandidates.filter(entry => entry.sequenceStartup)
    .slice(0, gridWarmSlots)
    .forEach(entry => warmEntries.add(entry));
  // Reconcile nearby cards plus the previous decoder owners so a card
  // leaving the viewport releases its slot on the same update.
  new Set([...nearbyEntries, ...mountedEntries]).forEach(entry => {
    const isSequenced = entry.sequenceStartup && Boolean(entry.activeGroupId);
    const shouldBeActive = canActivate(entry) && (
      !isSequenced || sequenceActiveEntries.has(entry)
    );
    const hasStartupSlot = isSequenced && sequenceMountedEntries.has(entry);
    const shouldBeMounted = shouldBeActive || hasStartupSlot || warmEntries.has(entry);
    // A browser may defer preload on a paused video. A visible card can
    // request muted playback as soon as it gets a slot, even before it has
    // a frame ready to show. Warmed cards outside the selection stay paused.
    requestPreviewPlayback(entry, hasStartupSlot);
    if (!shouldBeMounted && entry.isPrepared) {
      entry.isPrepared = false;
    }
    setPreviewMounted(
      entry,
      shouldBeMounted,
    );
    if (entry.isActive !== shouldBeActive) {
      entry.isActive = shouldBeActive;
      entry.setActive(shouldBeActive);
    }
  });
};

// A detail page can register hundreds of cards in one React commit. Coalesce
// lifecycle updates to one animation frame and share geometry reads between
// the visibility and warm-preview passes.
const scheduleActivePreviewUpdate = () => {
  if (activePreviewUpdateFrame !== undefined) { return; }
  activePreviewUpdateFrame = window.requestAnimationFrame(() => {
    activePreviewUpdateFrame = undefined;
    updateActivePreviews();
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
        syncNearbyEntry(entry);
      }
    });
    updateActivePreviews();
  }, {
    root: null,
    rootMargin: '0px',
    // An edge-touching entry can intersect with zero visible area. Request a
    // second notification as soon as a sliver of the card is actually visible.
    threshold: [0, 0.000001],
  });
  return observer;
};

const getPreloadObserver = (preloadAheadPx: number) => {
  if (typeof IntersectionObserver === 'undefined') { return undefined; }
  const existing = preloadObservers.get(preloadAheadPx);
  if (existing) { return existing; }
  const preloadObserver = new IntersectionObserver(observerEntries => {
    observerEntries.forEach(observerEntry => {
      const id = idsByElement.get(observerEntry.target);
      const entry = id ? entries.get(id) : undefined;
      if (entry?.preloadEnabled && entry.preloadAheadPx === preloadAheadPx) {
        entry.isInPreloadRange = observerEntry.isIntersecting;
        syncNearbyEntry(entry);
      }
    });
    scheduleActivePreviewUpdate();
  }, {
    root: null,
    rootMargin: `${preloadAheadPx}px 0px`,
    threshold: 0,
  });
  preloadObservers.set(preloadAheadPx, preloadObserver);
  return preloadObserver;
};

const isInViewport = (
  element: HTMLElement,
  geometryCache: PreviewGeometryCache,
) => {
  const { bottom, left, right, top } = getPreviewRect(element, geometryCache);
  return bottom > 0 &&
    right > 0 &&
    top < window.innerHeight &&
    left < window.innerWidth;
};

const isVideoActuallyFullscreen = () => {
  // Picture-in-Picture is intentionally excluded. Its player is designed to
  // survive route navigation while normal page previews keep working.
  const fullscreenElement = document.fullscreenElement;
  if (
    fullscreenElement instanceof HTMLVideoElement ||
    fullscreenElement?.querySelector?.('video')
  ) {
    return true;
  }
  return Array.from(document.querySelectorAll('video')).some(video =>
    (video as HTMLVideoElement & { webkitPresentationMode?: string })
      .webkitPresentationMode === 'fullscreen',
  );
};

const releaseStaleFullVideoPlayback = () => {
  if (isFullVideoPlaybackActive && !isVideoActuallyFullscreen()) {
    isFullVideoPlaybackActive = false;
  }
};

const refreshViewportIntersections = () => {
  // A route change can remove the full-list player before its fullscreen
  // callback runs. Reconcile against the browser state so a stale module-level
  // flag cannot keep newly mounted grid previews suspended.
  releaseStaleFullVideoPlayback();
  const geometryCache: PreviewGeometryCache = new Map();
  entries.forEach(entry => {
    entry.intersectionRatio = isInViewport(entry.element, geometryCache) ? 1 : 0;
    entry.isInPreloadRange = entry.preloadEnabled && isInPreviewPreloadRange(
      entry.element, entry.preloadAheadPx,
      geometryCache,
    );
    syncNearbyEntry(entry);
  });
  updateActivePreviews(geometryCache);
};

const scheduleViewportRefresh = () => {
  if (observer) {
    // The browser recomputes both intersection windows after resize. Only
    // rerank current candidates for the new screen size in the meantime.
    scheduleActivePreviewUpdate();
    return;
  }
  if (visibilityRefreshFrame !== undefined) { return; }
  visibilityRefreshFrame = window.requestAnimationFrame(() => {
    visibilityRefreshFrame = undefined;
    refreshViewportIntersections();
  });
};

const cancelScheduledViewportRefresh = () => {
  if (visibilityRefreshFrame === undefined) { return; }
  window.cancelAnimationFrame(visibilityRefreshFrame);
  visibilityRefreshFrame = undefined;
};

const onPageHide = () => {
  cancelScheduledViewportRefresh();
  if (activePreviewUpdateFrame !== undefined) {
    window.cancelAnimationFrame(activePreviewUpdateFrame);
    activePreviewUpdateFrame = undefined;
  }
  mountedEntries.forEach(entry => {
    entry.isPrepared = false;
    requestPreviewPlayback(entry, false);
    setPreviewMounted(entry, false);
    if (entry.isActive) {
      entry.isActive = false;
      entry.setActive(false, true);
    }
  });
};

const onPageShow = () => {
  if (document.hidden) { return; }
  cancelScheduledViewportRefresh();
  // Preserve the last observer decisions across a short mobile suspension.
  // Refill the bounded decoder queue from that state without forcing layout
  // for every card on the first interactive frame. IntersectionObserver will
  // deliver any genuine viewport changes after the browser resumes.
  scheduleActivePreviewUpdate();
};

const onVisibilityOrCapabilityChange = () => {
  if (document.hidden) { onPageHide(); }
  else { onPageShow(); }
};

const onFullscreenChange = () => {
  releaseStaleFullVideoPlayback();
  refreshViewportIntersections();
};

export const setFullVideoPlaybackActive = (isActive: boolean) => {
  if (isFullVideoPlaybackActive === isActive) { return; }
  isFullVideoPlaybackActive = isActive;
  updateActivePreviews();
};

const addMediaQueryListener = (query?: MediaQueryList) => {
  if (!query) { return; }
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
  document.addEventListener('visibilitychange', onVisibilityOrCapabilityChange);
  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('freeze', onPageHide);
  document.addEventListener('resume', onPageShow);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  window.addEventListener('focus', onPageShow);
  getConnection()?.addEventListener?.('change', onVisibilityOrCapabilityChange);
  addMediaQueryListener(getReducedMotionQuery());
  addMediaQueryListener(getCoarsePointerQuery());
};

const detachGlobalListeners = () => {
  if (!areGlobalListenersAttached || entries.size > 0) { return; }
  areGlobalListenersAttached = false;
  cancelScheduledViewportRefresh();
  if (activePreviewUpdateFrame !== undefined) {
    window.cancelAnimationFrame(activePreviewUpdateFrame);
    activePreviewUpdateFrame = undefined;
  }
  // Release observer registrations when a route removes the last preview.
  // Keeping empty observers alive is small by itself, but over repeated
  // route changes it leaves browser-side lifecycle bookkeeping behind.
  observer?.disconnect();
  preloadObservers.forEach(preloadObserver => preloadObserver.disconnect());
  observer = undefined;
  preloadObservers.clear();
  window.removeEventListener('resize', scheduleViewportRefresh);
  document.removeEventListener(
    'visibilitychange',
    onVisibilityOrCapabilityChange,
  );
  document.removeEventListener('fullscreenchange', onFullscreenChange);
  document.removeEventListener('freeze', onPageHide);
  document.removeEventListener('resume', onPageShow);
  getConnection()?.removeEventListener?.('change', onVisibilityOrCapabilityChange);
  window.removeEventListener('pagehide', onPageHide);
  window.removeEventListener('pageshow', onPageShow);
  window.removeEventListener('focus', onPageShow);
  removeMediaQueryListener(reducedMotionQuery);
  removeMediaQueryListener(coarsePointerQuery);
};

export default function useVideoPreviewLifecycle({
  ref,
  getObservationTarget,
  enabled,
  preloadEnabled = false,
  preloadAheadPx = PREVIEW_PRELOAD_AHEAD_PX,
  mountOnlyWhenVisible = false,
  requiresCapableDevice = false,
  activeGroupId,
  sequenceStartup = false,
  startupPriority = false,
  preloadUrl,
}: {
  ref: RefObject<HTMLElement | null>
  getObservationTarget?: (element: HTMLElement) => HTMLElement
  enabled: boolean
  preloadEnabled?: boolean
  preloadAheadPx?: number
  // Reserve the decoder for a visible player. Posters are handled separately.
  mountOnlyWhenVisible?: boolean
  requiresCapableDevice?: boolean
  activeGroupId?: string
  sequenceStartup?: boolean
  startupPriority?: boolean
  preloadUrl?: string
}) {
  const reactId = useId();
  const activationKey = requiresCapableDevice ? 'capable' : 'standard';
  const [previewState, setPreviewState] = useState<{
    activeKey?: string
    exitingKey?: string
    activationId: number
  }>({ activationId: 0 });
  const [isMounted, setIsMounted] = useState(false);
  const [isPlaybackRequested, setPlaybackRequested] = useState(false);
  const exitFrame = useRef<number | undefined>(undefined);
  const entryRef = useRef<PreviewEntry | undefined>(undefined);
  const shouldObserve = enabled || preloadEnabled;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const preloadEnabledRef = useRef(preloadEnabled);
  preloadEnabledRef.current = preloadEnabled;
  const startupPriorityRef = useRef(startupPriority);
  startupPriorityRef.current = startupPriority;

  useEffect(() => {
    const anchor = ref.current;
    if (!anchor || !shouldObserve) { return; }
    const element = getObservationTarget?.(anchor) ?? anchor;
    const id = `${reactId}-${Math.random().toString(36).slice(2)}`;
    const entry: PreviewEntry = {
      element,
      enabled: enabledRef.current,
      preloadEnabled: preloadEnabledRef.current,
      preloadAheadPx,
      mountOnlyWhenVisible,
      requiresCapableDevice,
      activeGroupId,
      sequenceStartup,
      startupPriority: startupPriorityRef.current,
      isPrepared: false,
      preloadUrl,
      isMounted: false,
      isInPreloadRange: false,
      intersectionRatio: 0,
      isActive: false,
      isPlaybackRequested: false,
      setPlaybackRequested,
      setMounted: mounted => {
        // Decoder-slot refills can mount five videos together. Treat ordinary
        // preview mounts as background rendering so React can interrupt that
        // work for a tap on navigation, tags, or controls. The card the user
        // explicitly targeted remains urgent for immediate feedback.
        if (startupPriorityRef.current) {
          setIsMounted(mounted);
        } else {
          startTransition(() => setIsMounted(mounted));
        }
      },
      setActive: (active, immediate = false) => {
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
        if (immediate) {
          if (exitFrame.current !== undefined) {
            cancelAnimationFrame(exitFrame.current);
            exitFrame.current = undefined;
          }
          setPreviewState(state => ({ activationId: state.activationId }));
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
    entryRef.current = entry;
    entries.set(id, entry);
    idsByElement.set(element, id);
    attachGlobalListeners();
    const viewportObserver = getObserver();
    // Keep first-viewport startup immediate. Deep batches use the browser's
    // observer geometry instead of forcing layout once per newly added card.
    if (entries.size <= 20 || !viewportObserver) {
      releaseStaleFullVideoPlayback();
      const geometryCache: PreviewGeometryCache = new Map();
      entry.intersectionRatio = isInViewport(element, geometryCache) ? 1 : 0;
      entry.isInPreloadRange = entry.preloadEnabled &&
        isInPreviewPreloadRange(element, preloadAheadPx, geometryCache);
      syncNearbyEntry(entry);
      if (sequenceStartup && !startupPriorityRef.current) {
        // A row can register several cards in one commit. Let them share one
        // decoder-queue pass while the explicitly targeted card starts now.
        scheduleActivePreviewUpdate();
      } else {
        updateActivePreviews(geometryCache);
      }
    }
    viewportObserver?.observe(element);
    if (entry.preloadEnabled) { getPreloadObserver(preloadAheadPx)?.observe(element); }
    return () => {
      if (exitFrame.current !== undefined) {
        cancelAnimationFrame(exitFrame.current);
        exitFrame.current = undefined;
      }
      setPreviewMounted(entry, false);
      requestPreviewPlayback(entry, false);
      entry.isActive = false;
      observer?.unobserve(element);
      if (entry.preloadEnabled) { preloadObservers.get(preloadAheadPx)?.unobserve(element); }
      idsByElement.delete(element);
      entries.delete(id);
      nearbyEntries.delete(entry);
      if (entryRef.current === entry) { entryRef.current = undefined; }
      detachGlobalListeners();
      if (entries.size > 0) { scheduleActivePreviewUpdate(); }
    };
  }, [
    activationKey,
    activeGroupId,
    getObservationTarget,
    shouldObserve,
    mountOnlyWhenVisible,
    sequenceStartup,
    preloadAheadPx,
    preloadUrl,
    reactId,
    ref,
    requiresCapableDevice,
  ]);

  useEffect(() => {
    const entry = entryRef.current;
    if (!entry || entry.preloadEnabled === preloadEnabled) { return; }
    entry.preloadEnabled = preloadEnabled;
    if (preloadEnabled) {
      entry.isInPreloadRange = isInPreviewPreloadRange(
        entry.element, entry.preloadAheadPx, new Map(),
      );
      getPreloadObserver(entry.preloadAheadPx)?.observe(entry.element);
    } else {
      entry.isInPreloadRange = false;
      preloadObservers.get(entry.preloadAheadPx)?.unobserve(entry.element);
    }
    // The card can still be playing when its background preload window moves.
    // Keep its viewport observation, video element, and decoder state.
    syncNearbyEntry(entry);
    scheduleActivePreviewUpdate();
  }, [preloadEnabled]);

  useEffect(() => {
    const entry = entryRef.current;
    if (!entry || (entry.enabled === enabled &&
      entry.startupPriority === startupPriority)) { return; }
    entry.enabled = enabled;
    entry.startupPriority = startupPriority;
    if (enabled && startupPriority) {
      // The target can move under a swipe or hover before IntersectionObserver
      // delivers its update. Check just this card so it can start this frame.
      const geometryCache: PreviewGeometryCache = new Map();
      entry.intersectionRatio = isInViewport(entry.element, geometryCache) ? 1 : 0;
      syncNearbyEntry(entry);
      if (entry.intersectionRatio > 0 && entry.isMounted) {
        // A warm mount may still be waiting in a React transition.
        entry.setMounted(true);
      }
      updateActivePreviews(geometryCache);
    } else {
      scheduleActivePreviewUpdate();
    }
  }, [enabled, startupPriority]);

  return {
    shouldMount: (enabled || preloadEnabled) && isMounted,
    shouldPlay: enabled && (isPlaybackRequested || previewState.activeKey === activationKey),
    isActive: enabled && previewState.activeKey === activationKey,
    isExiting: enabled && previewState.exitingKey === activationKey,
    activationId: previewState.activationId,
    markPrepared: () => {
      const entry = entryRef.current;
      if (!entry?.isMounted) { return false; }
      if (entry.isPrepared) { return entry.isActive; }
      entry.isPrepared = true;
      const capabilities = getCurrentDeviceCapabilities();
      const shouldActivate = entry.enabled &&
        entry.intersectionRatio > 0 &&
        !document.hidden &&
        !isFullVideoPlaybackActive &&
        canAutoplayGeneratedVideoPreview(capabilities) &&
        (
          !entry.requiresCapableDevice ||
          canAutoplayLargeVideoPreview(capabilities)
        );
      if (shouldActivate && !entry.isActive) {
        entry.isActive = true;
        entry.setActive(true);
      }
      // LoadedData events can arrive together. Refill all newly available
      // decoder slots once per frame instead of rescanning the full grid for
      // every event, while the decoded card starts immediately above.
      scheduleActivePreviewUpdate();
      return shouldActivate;
    },
  };
}

'use client';

import { RefObject, useEffect, useId, useState } from 'react';

const SCROLL_IDLE_DELAY_MS = 180;
const PREVIEW_OBSERVER_THRESHOLDS = [0, 0.25, 0.5, 0.75, 1];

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
  requiresCapableDevice: boolean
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
let observer: IntersectionObserver | undefined;
let isScrolling = false;
let scrollIdleTimer: ReturnType<typeof setTimeout> | undefined;
let areGlobalListenersAttached = false;
let reducedMotionQuery: MediaQueryList | undefined;
let coarsePointerQuery: MediaQueryList | undefined;

const getReducedMotionQuery = () =>
  reducedMotionQuery ??= window.matchMedia('(prefers-reduced-motion: reduce)');

const getCoarsePointerQuery = () =>
  coarsePointerQuery ??= window.matchMedia('(pointer: coarse)');

export const getVideoPreviewLimit = ({
  reducedMotion,
  saveData,
  deviceMemory,
  hardwareConcurrency,
}: DeviceCapabilities) => {
  if (reducedMotion) { return 0; }
  if (saveData) { return 1; }
  if (
    (deviceMemory !== undefined && deviceMemory <= 4) ||
    (hardwareConcurrency !== undefined && hardwareConcurrency <= 4)
  ) {
    return 4;
  }
  if (
    (deviceMemory !== undefined && deviceMemory >= 8) &&
    (hardwareConcurrency !== undefined && hardwareConcurrency >= 12)
  ) {
    return 8;
  }
  if (
    (deviceMemory !== undefined && deviceMemory >= 8) &&
    (hardwareConcurrency !== undefined && hardwareConcurrency >= 8)
  ) {
    return 6;
  }
  return 4;
};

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
  deviceMemory !== undefined &&
  deviceMemory >= 8 &&
  hardwareConcurrency !== undefined &&
  hardwareConcurrency >= 8;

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

const distanceFromViewportCenter = (element: HTMLElement) => {
  const rect = element.getBoundingClientRect();
  return Math.abs((rect.top + rect.bottom) / 2 - window.innerHeight / 2);
};

const updateActivePreviews = () => {
  const capabilities = typeof window !== 'undefined'
    ? getCurrentDeviceCapabilities()
    : undefined;
  const limit = !capabilities || isScrolling || document.hidden
    ? 0
    : getVideoPreviewLimit(capabilities);
  const allowLargeVideoPreview = capabilities
    ? canAutoplayLargeVideoPreview(capabilities)
    : false;
  if (limit === 0) {
    entries.forEach(entry => {
      if (entry.isActive) {
        entry.isActive = false;
        entry.setActive(false);
      }
    });
    return;
  }
  const candidates = [...entries.entries()]
    .filter(([, entry]) =>
      entry.enabled &&
      (!entry.requiresCapableDevice || allowLargeVideoPreview) &&
      entry.intersectionRatio > 0,
    )
    .sort(([, left], [, right]) =>
      right.intersectionRatio - left.intersectionRatio ||
      distanceFromViewportCenter(left.element) -
        distanceFromViewportCenter(right.element),
    );
  const nextActiveIds = new Set<string>();
  let remainingBudget = limit;
  candidates.forEach(([id, entry]) => {
    // Original-file fallbacks cost twice as much as generated short previews.
    const cost = entry.requiresCapableDevice ? 2 : 1;
    if (cost <= remainingBudget) {
      nextActiveIds.add(id);
      remainingBudget -= cost;
    }
  });

  entries.forEach((entry, id) => {
    const shouldBeActive = nextActiveIds.has(id);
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
    threshold: PREVIEW_OBSERVER_THRESHOLDS,
  });
  return observer;
};

const onScroll = () => {
  if (!isScrolling) {
    isScrolling = true;
    updateActivePreviews();
  }
  if (scrollIdleTimer) { clearTimeout(scrollIdleTimer); }
  scrollIdleTimer = setTimeout(() => {
    isScrolling = false;
    scrollIdleTimer = undefined;
    updateActivePreviews();
  }, SCROLL_IDLE_DELAY_MS);
};

const onVisibilityOrCapabilityChange = () => updateActivePreviews();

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
  window.addEventListener('scroll', onScroll, { passive: true, capture: true });
  window.addEventListener('resize', onVisibilityOrCapabilityChange, {
    passive: true,
  });
  document.addEventListener('visibilitychange', onVisibilityOrCapabilityChange);
  addMediaQueryListener(getReducedMotionQuery());
  addMediaQueryListener(getCoarsePointerQuery());
};

const detachGlobalListeners = () => {
  if (!areGlobalListenersAttached || entries.size > 0) { return; }
  areGlobalListenersAttached = false;
  window.removeEventListener('scroll', onScroll, { capture: true });
  window.removeEventListener('resize', onVisibilityOrCapabilityChange);
  document.removeEventListener(
    'visibilitychange',
    onVisibilityOrCapabilityChange,
  );
  removeMediaQueryListener(reducedMotionQuery);
  removeMediaQueryListener(coarsePointerQuery);
  if (scrollIdleTimer) {
    clearTimeout(scrollIdleTimer);
    scrollIdleTimer = undefined;
  }
  isScrolling = false;
};

export default function useVideoPreviewLifecycle({
  ref,
  enabled,
  requiresCapableDevice = false,
}: {
  ref: RefObject<HTMLElement | null>
  enabled: boolean
  requiresCapableDevice?: boolean
}) {
  const reactId = useId();
  const activationKey = requiresCapableDevice ? 'capable' : 'standard';
  const [activeKey, setActiveKey] = useState<string>();

  useEffect(() => {
    const element = ref.current;
    if (!element || !enabled) { return; }
    const id = `${reactId}-${Math.random().toString(36).slice(2)}`;
    const entry: PreviewEntry = {
      element,
      enabled,
      requiresCapableDevice,
      intersectionRatio: 0,
      isActive: false,
      setActive: active => setActiveKey(active ? activationKey : undefined),
    };
    entries.set(id, entry);
    idsByElement.set(element, id);
    attachGlobalListeners();
    getObserver()?.observe(element);

    return () => {
      if (entry.isActive) { entry.setActive(false); }
      observer?.unobserve(element);
      idsByElement.delete(element);
      entries.delete(id);
      detachGlobalListeners();
      updateActivePreviews();
    };
  }, [activationKey, enabled, reactId, ref, requiresCapableDevice]);

  return enabled && activeKey === activationKey;
}

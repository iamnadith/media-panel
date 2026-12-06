'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { DETAIL_NAVIGATION_GRACE_MS, DETAIL_NAVIGATION_START_EVENT } from './detail-navigation-status';

const PROCESSING_REFRESH_INTERVAL_MS = 30_000;

/** Keep an already-open processing detail current after the worker finishes. */
export default function MediaDetailStatusRefresh() {
  const router = useRouter();

  useEffect(() => {
    let timer: number | undefined;
    let deferUntil = 0;
    let dueAt = Date.now() + PROCESSING_REFRESH_INTERVAL_MS;
    const canRefresh = () => document.visibilityState === 'visible' && navigator.onLine;
    const refresh = () => {
      if (canRefresh() && Date.now() >= deferUntil) { router.refresh(); }
      schedule();
    };
    const schedule = (delay = PROCESSING_REFRESH_INTERVAL_MS) => {
      window.clearTimeout(timer);
      const now = Date.now();
      dueAt = now + delay;
      if (canRefresh()) { timer = window.setTimeout(refresh, Math.max(delay, deferUntil - now)); }
    };
    const onAvailabilityChange = () => schedule(0);
    const onNavigationStart = () => {
      deferUntil = Date.now() + DETAIL_NAVIGATION_GRACE_MS;
      // Keep a due poll from replacing a deliberate route transition.
      schedule(Math.max(0, dueAt - Date.now()));
    };
    schedule();
    document.addEventListener('visibilitychange', onAvailabilityChange);
    window.addEventListener('online', onAvailabilityChange);
    window.addEventListener('offline', onAvailabilityChange);
    window.addEventListener('popstate', onNavigationStart, true);
    window.addEventListener(DETAIL_NAVIGATION_START_EVENT, onNavigationStart);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onAvailabilityChange);
      window.removeEventListener('online', onAvailabilityChange);
      window.removeEventListener('offline', onAvailabilityChange);
      window.removeEventListener('popstate', onNavigationStart, true);
      window.removeEventListener(DETAIL_NAVIGATION_START_EVENT, onNavigationStart);
    };
  }, [router]);

  return null;
}

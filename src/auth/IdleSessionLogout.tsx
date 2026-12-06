'use client';

import { useAppState } from '@/app/AppState';
import { PATH_SIGN_IN } from '@/app/path';
import { signOutAction } from '@/auth/actions';
import { useEffect, useRef } from 'react';

const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const LOGOUT_RETRY_MS = 15_000;
const ACTIVITY_WRITE_INTERVAL_MS = 1_000;
const LAST_ACTIVITY_KEY = 'media-panel:last-session-activity';
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const;

const getLastActivity = () => {
  try {
    const value = Number(window.localStorage.getItem(LAST_ACTIVITY_KEY));
    return Number.isFinite(value) && value > 0 ? value : undefined;
  } catch {
    return undefined;
  }
};

const storeLastActivity = (value: number) => {
  try { window.localStorage.setItem(LAST_ACTIVITY_KEY, `${value}`); } catch {}
};

export default function IdleSessionLogout() {
  const { isUserSignedIn } = useAppState();
  const logoutStartedRef = useRef(false);

  useEffect(() => {
    if (!isUserSignedIn) {
      logoutStartedRef.current = false;
      return;
    }

    let lastActivity = Date.now();
    let lastActivityWrite = lastActivity;
    let disposed = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let activityWrite: ReturnType<typeof setTimeout> | undefined;
    const logoutForInactivity = () => {
      if (logoutStartedRef.current) { return; }
      logoutStartedRef.current = true;
      void signOutAction().then(() => {
        window.location.replace(PATH_SIGN_IN);
      }).catch(() => {
        if (disposed) { return; }
        logoutStartedRef.current = false;
        clearTimeout(timeout);
        timeout = setTimeout(schedule, LOGOUT_RETRY_MS);
      });
    };
    const schedule = () => {
      if (timeout) { clearTimeout(timeout); }
      const latestActivity = Math.max(lastActivity, getLastActivity() ?? 0);
      const remaining = latestActivity + IDLE_TIMEOUT_MS - Date.now();
      if (remaining <= 0) {
        logoutForInactivity();
        return;
      }
      // Activity can move the deadline after this check, including in other tabs.
      timeout = setTimeout(schedule, remaining);
    };
    const flushActivity = () => {
      clearTimeout(activityWrite);
      activityWrite = undefined;
      lastActivityWrite = Date.now();
      if (lastActivity > (getLastActivity() ?? 0)) { storeLastActivity(lastActivity); }
    };
    const recordActivity = () => {
      if (logoutStartedRef.current) { return; }
      lastActivity = Date.now();
      const wait = lastActivityWrite + ACTIVITY_WRITE_INTERVAL_MS - lastActivity;
      if (wait <= 0) { flushActivity(); }
      else { activityWrite ??= setTimeout(flushActivity, wait); }
    };
    const flushPendingActivity = () => {
      if (activityWrite !== undefined) { flushActivity(); }
    };
    const onVisibilityChange = () => {
      if (document.hidden) { flushPendingActivity(); }
      else { schedule(); }
    };

    // A new authenticated session must never inherit a timestamp from a
    // previous user or a session that ended hours ago. Reusing it made a
    // successful private-mode login immediately satisfy the idle timeout.
    storeLastActivity(lastActivity);
    schedule();
    ACTIVITY_EVENTS.forEach(event => window.addEventListener(event, recordActivity, {
      passive: true,
    }));
    window.addEventListener('pagehide', flushPendingActivity);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      disposed = true;
      if (timeout) { clearTimeout(timeout); }
      clearTimeout(activityWrite);
      ACTIVITY_EVENTS.forEach(event => window.removeEventListener(event, recordActivity));
      window.removeEventListener('pagehide', flushPendingActivity);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isUserSignedIn]);

  return null;
}

'use client';

import { useCallback, useEffect, useRef } from 'react';

// Preview videos are intentionally retried only a few times. A broken source
// must not create an infinite reload loop, but a transient mobile connection,
// decoder wake-up, or page-resume race should not require a full page refresh.
const RETRY_DELAYS_MS = [180, 500, 1200, 2500] as const;
const DECODE_WATCHDOG_MS = 12_000;

type VideoPreviewRecoveryOptions = {
  videoRef: React.RefObject<HTMLVideoElement | null>
  active: boolean
  recoverWhileInactive?: boolean
  suspendRecovery?: boolean
  startupTimeoutMs?: number
  src?: string
  onFatalError?: () => void
}

export default function useVideoPreviewRecovery({
  videoRef,
  active,
  recoverWhileInactive = false,
  suspendRecovery = false,
  startupTimeoutMs,
  src,
  onFatalError,
}: VideoPreviewRecoveryOptions) {
  const retryCountRef = useRef(0);
  const hasReportedFatalError = useRef(false);
  const retryTimerRef = useRef<number | undefined>(undefined);
  const decodeWatchdogRef = useRef<number | undefined>(undefined);
  const startupTimerRef = useRef<number | undefined>(undefined);
  const hasDecodedFrameRef = useRef(false);
  const sourceRef = useRef(src);
  const activeRef = useRef(active);
  const suspendRecoveryRef = useRef(suspendRecovery);
  const recoverWhileInactiveRef = useRef(recoverWhileInactive);
  const onFatalErrorRef = useRef(onFatalError);
  const scheduleRetryRef = useRef<(forceReload?: boolean) => void>(
    () => undefined,
  );
  const armDecodeWatchdogRef = useRef<() => void>(() => undefined);
  activeRef.current = active;
  suspendRecoveryRef.current = suspendRecovery;
  recoverWhileInactiveRef.current = recoverWhileInactive;
  onFatalErrorRef.current = onFatalError;

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== undefined) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = undefined;
    }
  }, []);

  const clearDecodeWatchdog = useCallback(() => {
    if (decodeWatchdogRef.current !== undefined) {
      window.clearTimeout(decodeWatchdogRef.current);
      decodeWatchdogRef.current = undefined;
    }
  }, []);

  const clearStartupTimer = useCallback(() => {
    window.clearTimeout(startupTimerRef.current);
    startupTimerRef.current = undefined;
  }, []);

  const markDecoded = () => {
    hasDecodedFrameRef.current = true;
    clearStartupTimer();
  };

  const canRecover = useCallback(() =>
    !suspendRecoveryRef.current && !hasReportedFatalError.current &&
    (activeRef.current || recoverWhileInactiveRef.current), []);

  const resetRetryBudget = useCallback(() => {
    retryCountRef.current = 0;
    hasReportedFatalError.current = false;
  }, []);

  const reportFatalError = useCallback(() => {
    if (hasReportedFatalError.current) { return; }
    hasReportedFatalError.current = true;
    clearRetryTimer();
    clearDecodeWatchdog();
    clearStartupTimer();
    onFatalErrorRef.current?.();
  }, [clearDecodeWatchdog, clearRetryTimer, clearStartupTimer]);

  const armStartupTimer = useCallback(() => {
    if (!startupTimeoutMs || startupTimerRef.current !== undefined || hasDecodedFrameRef.current ||
        !activeRef.current || !canRecover() || document.hidden) { return; }
    // Media progress can keep resetting the inactivity watchdog before a
    // frame decodes. Keep a separate limit for holding a shared startup slot.
    startupTimerRef.current = window.setTimeout(() => {
      startupTimerRef.current = undefined;
      if (!document.hidden && activeRef.current && canRecover() && videoRef.current &&
          videoRef.current.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        reportFatalError();
      }
    }, startupTimeoutMs);
  }, [canRecover, reportFatalError, startupTimeoutMs, videoRef]);

  const playWithRetry = useCallback((
    reload = false,
    forcePlay = false,
  ) => {
    const video = videoRef.current;
    if (!video || !canRecover() || document.hidden) { return; }
    if (reload) {
      try { video.load(); } catch { /* browser may be tearing down */ }
      armDecodeWatchdogRef.current();
    }
    if (!activeRef.current && !forcePlay) { return; }
    void video.play().catch(error => {
      if (videoRef.current !== video || error?.name === 'AbortError') { return; }
      // play() can reject while a mobile browser is resuming a suspended
      // document. The retry path below handles that without hiding the card.
      scheduleRetryRef.current();
    });
  }, [canRecover, videoRef]);

  const scheduleRetry = useCallback((forceReload = false) => {
    if (!canRecover() || document.hidden || retryTimerRef.current !== undefined) {
      return;
    }
    const retryIndex = retryCountRef.current;
    if (retryIndex >= RETRY_DELAYS_MS.length) {
      // The same failed request can reject play() and dispatch a media error.
      reportFatalError();
      return;
    }
    retryTimerRef.current = window.setTimeout(() => {
      retryTimerRef.current = undefined;
      const video = videoRef.current;
      if (!video || !canRecover() || document.hidden) { return; }
      retryCountRef.current += 1;
      // A media error leaves the element in a failed state until load() is
      // called. Calling it only on recovery attempts avoids needless reloads
      // during normal buffering.
      const shouldReload = forceReload ||
        !activeRef.current ||
        Boolean(video.error) ||
        video.networkState === HTMLMediaElement.NETWORK_NO_SOURCE;
      playWithRetry(shouldReload);
    }, RETRY_DELAYS_MS[retryIndex]);
  }, [canRecover, reportFatalError, playWithRetry, videoRef]);

  // Keep play's catch handler pointed at the current retry callback. This
  // small indirection avoids a circular callback dependency while preserving
  // stable event handlers for the video element.
  scheduleRetryRef.current = scheduleRetry;

  const armDecodeWatchdog = useCallback(() => {
    clearDecodeWatchdog();
    if (!canRecover() || document.hidden) { return; }
    decodeWatchdogRef.current = window.setTimeout(() => {
      decodeWatchdogRef.current = undefined;
      const video = videoRef.current;
      if (
        !video ||
        video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
      ) { return; }
      scheduleRetryRef.current(true);
    }, DECODE_WATCHDOG_MS);
  }, [canRecover, clearDecodeWatchdog, videoRef]);
  armDecodeWatchdogRef.current = armDecodeWatchdog;

  useEffect(() => {
    if (sourceRef.current === src) { return; }
    sourceRef.current = src;
    hasDecodedFrameRef.current = false;
    resetRetryBudget();
    clearRetryTimer();
    clearStartupTimer();
    armDecodeWatchdog();
    armStartupTimer();
  }, [armDecodeWatchdog, armStartupTimer, clearRetryTimer, clearStartupTimer, resetRetryBudget, src]);

  useEffect(() => {
    if ((!active && !recoverWhileInactive) || !src) {
      clearDecodeWatchdog();
      return;
    }
    armDecodeWatchdog();
    return clearDecodeWatchdog;
  }, [
    active,
    armDecodeWatchdog,
    clearDecodeWatchdog,
    recoverWhileInactive,
    src,
  ]);

  useEffect(() => {
    if (suspendRecovery) {
      clearRetryTimer();
      clearDecodeWatchdog();
      return;
    }
    if (!active) {
      videoRef.current?.pause();
      if (!recoverWhileInactive) {
        clearRetryTimer();
        clearDecodeWatchdog();
        resetRetryBudget();
      }
      return;
    }
    const retryIfVisible = () => {
      const video = videoRef.current;
      if (!video || document.hidden) { return; }
      armStartupTimer();
      const shouldReload = Boolean(video.error) ||
        video.networkState === HTMLMediaElement.NETWORK_NO_SOURCE;
      playWithRetry(shouldReload);
    };
    let wakeFrame: number | undefined;
    const cancelWake = () => {
      if (wakeFrame === undefined) { return; }
      window.cancelAnimationFrame(wakeFrame);
      wakeFrame = undefined;
    };
    const onWake = () => {
      if (document.hidden || wakeFrame !== undefined) { return; }
      wakeFrame = window.requestAnimationFrame(() => {
        wakeFrame = undefined;
        retryIfVisible();
      });
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        cancelWake();
        clearStartupTimer();
      } else { onWake(); }
    };
    // The video is already mounted by the time this effect runs. Start the
    // request in this task so cached previews do not spend an extra turn in
    // the event loop before playback begins. The normal retry path still
    // handles browsers that reject play while resuming or waiting for data.
    retryIfVisible();
    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('resume', onWake);
    window.addEventListener('pageshow', onWake);
    window.addEventListener('focus', onWake);
    return () => {
      cancelWake();
      clearStartupTimer();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('resume', onWake);
      window.removeEventListener('pageshow', onWake);
      window.removeEventListener('focus', onWake);
    };
  }, [
    active,
    armStartupTimer,
    clearDecodeWatchdog,
    clearRetryTimer,
    clearStartupTimer,
    playWithRetry,
    recoverWhileInactive,
    resetRetryBudget,
    suspendRecovery,
    videoRef,
  ]);

  useEffect(() => () => {
    clearRetryTimer();
    clearDecodeWatchdog();
  }, [clearDecodeWatchdog, clearRetryTimer]);

  return {
    onLoadStart: () => armDecodeWatchdog(),
    onProgress: () => {
      const video = videoRef.current;
      if (video && video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        if (!video.error) { clearRetryTimer(); }
        armDecodeWatchdog();
      }
    },
    onCanPlay: () => {
      markDecoded();
      clearRetryTimer();
      clearDecodeWatchdog();
      playWithRetry();
    },
    onLoadedData: (forcePlay = false) => {
      markDecoded();
      clearRetryTimer();
      clearDecodeWatchdog();
      playWithRetry(false, forcePlay);
    },
    onPlaying: () => {
      markDecoded();
      resetRetryBudget();
      clearRetryTimer();
      clearDecodeWatchdog();
    },
    onStalled: () => {
      // The browser reports a stall before slower connections necessarily
      // need a reload. Give the existing startup watchdog its full window.
      if (activeRef.current &&
        (videoRef.current?.readyState ?? 0) >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        scheduleRetry();
      }
    },
    onError: () => scheduleRetry(true),
    retryNow: () => playWithRetry(true),
  };
}

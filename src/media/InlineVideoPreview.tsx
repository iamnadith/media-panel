'use client';

import { clsx } from 'clsx/lite';
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import useVideoPreviewRecovery from './useVideoPreviewRecovery';
import { releaseVideoElement } from './release-video-element';

const SHARED_PREVIEW_STARTUP_TIMEOUT_MS = 20_000;

export default function InlineVideoPreview({
  src,
  active,
  play = active,
  priority = false,
  sequenceStartup = false,
  onError,
  onPrepared,
  onPlaying,
}: {
  src: string
  active: boolean
  play?: boolean
  priority?: boolean
  sequenceStartup?: boolean
  onError: () => void
  onPrepared?: () => boolean
  onPlaying?: () => void
}) {
  const [hasStartedPlaying, setHasStartedPlaying] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);
  const attachVideo = useCallback((video: HTMLVideoElement | null) => {
    ref.current = video;
    if (!video) { return; }
    video.defaultMuted = true;
    video.muted = true;
  }, []);
  const hasReportedPreparedRef = useRef(false);
  const recovery = useVideoPreviewRecovery({
    videoRef: ref,
    active: play,
    recoverWhileInactive: true,
    startupTimeoutMs: sequenceStartup ? SHARED_PREVIEW_STARTUP_TIMEOUT_MS : undefined,
    src,
    onFatalError: onError,
  });
  useEffect(() => {
    const video = ref.current;
    return () => {
      // React can replay an effect while keeping the same DOM node. Removing
      // its source then leaves a mounted preview with no stream to play.
      if (video?.isConnected) { video.pause(); }
      else { releaseVideoElement(video); }
    };
  }, []);
  const revealFrame = () => {
    if (priority) { setHasStartedPlaying(true); }
    else { startTransition(() => setHasStartedPlaying(true)); }
  };
  const reportPreparedFrame = () => {
    if (hasReportedPreparedRef.current) {
      recovery.onCanPlay();
      return;
    }
    hasReportedPreparedRef.current = true;
    const shouldPlayImmediately = onPrepared?.() ?? play;
    recovery.onLoadedData(shouldPlayImmediately);
  };
  return <video
    ref={attachVideo}
    className={clsx(
      'media-card-inline-preview absolute inset-0 w-full h-full object-cover pointer-events-none',
      'transition-opacity duration-150',
      hasStartedPlaying && active ? 'opacity-100' : 'opacity-0',
    )}
    aria-hidden="true"
    tabIndex={-1}
    controls={false}
    playsInline
    muted
    loop
    disablePictureInPicture
    disableRemotePlayback
    preload="auto"
    src={src}
    onLoadStart={() => {
      setHasStartedPlaying(false);
      hasReportedPreparedRef.current = false;
      recovery.onLoadStart();
    }}
    onLoadedData={reportPreparedFrame}
    onProgress={recovery.onProgress}
    // Some mobile resume/cache paths surface canplay without React observing
    // the earlier loadeddata event. Treat either event as a decoded frame so
    // the queue cannot leave a ready preview paused and unaccounted for.
    onCanPlay={reportPreparedFrame}
    onPlaying={() => {
      revealFrame();
      if (!hasReportedPreparedRef.current) {
        hasReportedPreparedRef.current = true;
        onPrepared?.();
      }
      recovery.onPlaying();
      onPlaying?.();
    }}
    onPause={() => setHasStartedPlaying(false)}
    // Once a frame has decoded, leave it painted while the next segment
    // buffers. Making the video transparent here exposed a blank poster and
    // looked as if a still-playing preview had disappeared.
    onWaiting={() => undefined}
    onStalled={() => {
      recovery.onStalled();
    }}
    onError={() => {
      setHasStartedPlaying(false);
      recovery.onError();
    }}
  />;
}

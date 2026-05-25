'use client';

import {
  Media,
  altTextForMedia,
  doesMediaNeedBlurCompatibility,
  getMediaPosterUrl,
  getMediaPreviewUrl,
  getMediaAspectRatio,
  getMediaPlaybackUrl,
  isVideoMedia,
} from '.';
import { MediaSetCategory } from '../category';
import ImageMedium from '@/components/image/ImageMedium';
import { clsx } from 'clsx/lite';
import { pathForMedia } from '@/app/path';
import { SHOULD_PREFETCH_ALL_LINKS } from '@/app/config';
import { useEffect, useRef, useState } from 'react';
import useVisibility from '@/utility/useVisibility';
import LinkWithStatus from '@/components/LinkWithStatus';
import Spinner from '@/components/Spinner';
import MediaColors from './color/MediaColors';

const FALLBACK_PLAYBACK_PREVIEW_SECONDS = 60;

export default function MediaMedium({
  photo,
  selected,
  priority,
  prefetch = SHOULD_PREFETCH_ALL_LINKS,
  className,
  onVisible,
  debugColor,
  enableVideoPreview = true,
  allowPlaybackFallback = true,
  ...categories
}: {
  photo: Media
  selected?: boolean
  priority?: boolean
  prefetch?: boolean
  className?: string
  onVisible?: () => void
  debugColor?: boolean
  enableVideoPreview?: boolean
  allowPlaybackFallback?: boolean
} & MediaSetCategory) {
  const ref = useRef<HTMLAnchorElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [canInlinePreview, setCanInlinePreview] = useState(false);
  const [videoReadyMediaId, setVideoReadyMediaId] = useState<string>();
  const [videoFailedMediaId, setVideoFailedMediaId] = useState<string>();
  const [posterFailedMediaId, setPosterFailedMediaId] = useState<string>();
  const [shouldShowVideo, setShouldShowVideo] = useState(false);
  const isVideoReady = videoReadyMediaId === photo.id;
  const hasVideoFailed = videoFailedMediaId === photo.id;
  const hasPosterFailed = posterFailedMediaId === photo.id;
  const posterSrc = getMediaPosterUrl(photo);
  const previewSrc = getMediaPreviewUrl(photo);
  const playbackSrc = getMediaPlaybackUrl(photo);
  const shouldUsePlaybackFallback = Boolean(
    allowPlaybackFallback &&
    playbackSrc &&
    !previewSrc &&
    !posterSrc,
  );
  const activeVideoSrc = (
    enableVideoPreview &&
    canInlinePreview
  )
    ? previewSrc || (shouldUsePlaybackFallback ? playbackSrc : undefined)
    : undefined;
  const isUsingPlaybackFallback = Boolean(
    activeVideoSrc &&
    playbackSrc &&
    activeVideoSrc === playbackSrc,
  );

  useEffect(() => {
    if (typeof window === 'undefined') { return; }
    const reducedMotionQuery = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    );
    const update = () => {
      setCanInlinePreview(!reducedMotionQuery.matches);
    };
    update();
    reducedMotionQuery.addEventListener('change', update);
    return () => {
      reducedMotionQuery.removeEventListener('change', update);
    };
  }, []);

  useVisibility({
    ref,
    onVisible: () => {
      onVisible?.();
      if (isVideoMedia(photo) && activeVideoSrc) {
        setShouldShowVideo(true);
        if (videoRef.current) {
          videoRef.current.play().catch(() => {});
        }
      }
    },
    onHidden: () => {
      if (videoRef.current) {
        videoRef.current.pause();
        videoRef.current.currentTime = 0;
      }
      setVideoReadyMediaId(undefined);
      setVideoFailedMediaId(undefined);
      setShouldShowVideo(false);
    },
  });

  useEffect(() => {
    if (shouldShowVideo && isVideoMedia(photo) && videoRef.current) {
      videoRef.current.play().catch(() => {});
    }
  }, [activeVideoSrc, shouldShowVideo, photo]);

  return (
    <LinkWithStatus
      ref={ref}
      href={pathForMedia({ photo, ...categories })}
      className={clsx(
        'group',
        'active:brightness-75',
        selected && 'brightness-50',
        className,
      )}
      prefetch={prefetch}
    >
      {({ isLoading }) =>
        <div className="w-full h-full">
          {isLoading &&
            <div className={clsx(
              'absolute inset-0 flex items-center justify-center',
              'text-white bg-black/25 backdrop-blur-xs',
              'animate-fade-in',
              'z-10',
            )}>
              <Spinner size={20} color="text" />
            </div>}
          {debugColor && photo.colorData &&
            <div className={clsx(
              'absolute inset-2 z-10',
              'opacity-0 group-hover:opacity-100 transition-opacity',
            )}>
              <MediaColors
                className="justify-end"
                colorData={photo.colorData}
              />
            </div>}
          {isVideoMedia(photo)
            ? <div
              className={clsx(
                'relative w-full h-full overflow-hidden',
                'bg-black',
              )}
              style={{ aspectRatio: getMediaAspectRatio(photo) }}
            >
              {posterSrc && !hasPosterFailed
                ? <img
                  src={posterSrc}
                  alt={altTextForMedia(photo)}
                  className="w-full h-full object-cover"
                  loading="lazy"
                  onError={() => setPosterFailedMediaId(photo.id)}
                />
                : <div className="absolute inset-0 bg-black" />}
              {/* Overlay video fades in once ready */}
              {activeVideoSrc && !hasVideoFailed && (
                <video
                  ref={videoRef}
                  className={clsx(
                    'absolute inset-0 w-full h-full object-cover',
                    'transition-opacity duration-200',
                    isVideoReady
                      ? 'opacity-100'
                      : 'opacity-0',
                  )}
                  poster={posterSrc}
                  playsInline
                  muted
                  loop
                  autoPlay
                  preload={isUsingPlaybackFallback ? 'none' : 'metadata'}
                  src={activeVideoSrc}
                  onLoadedData={() => {
                    setVideoReadyMediaId(photo.id);
                  }}
                  onLoadedMetadata={event => {
                    if (!isUsingPlaybackFallback) { return; }
                    const video = event.currentTarget;
                    const duration = Number.isFinite(video.duration)
                      ? video.duration
                      : 0;
                    const clipStart = Math.max((duration / 2) - 30, 0);
                    video.currentTime = clipStart;
                  }}
                  onTimeUpdate={event => {
                    if (!isUsingPlaybackFallback) { return; }
                    const video = event.currentTarget;
                    const duration = Number.isFinite(video.duration)
                      ? video.duration
                      : 0;
                    const clipStart = Math.max((duration / 2) - 30, 0);
                    if (
                      video.currentTime >=
                      clipStart + FALLBACK_PLAYBACK_PREVIEW_SECONDS
                    ) {
                      video.currentTime = clipStart;
                      video.play().catch(() => {});
                    }
                  }}
                  onError={() => setVideoFailedMediaId(photo.id)}
                />
              )}
              <div
                className={clsx(
                  'absolute inset-0 pointer-events-none',
                  'transition-opacity duration-200',
                  isVideoReady && !hasVideoFailed
                    ? 'opacity-0 group-hover:opacity-20'
                    : 'opacity-100',
                  'bg-gradient-to-b from-black/30 via-black/10 to-black/40',
                )}
              />
            </div>
            : <ImageMedium
              src={photo.url}
              aspectRatio={photo.aspectRatio}
              blurDataURL={photo.blurData}
              blurCompatibilityMode={doesMediaNeedBlurCompatibility(photo)}
              className="flex object-cover w-full h-full"
              classNameImage="object-cover w-full h-full"
              alt={altTextForMedia(photo)}
              priority={priority}
            />}
        </div>}
    </LinkWithStatus>
  );
};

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

const VIDEO_FALLBACK_PREVIEW_SECONDS = 30;

export default function MediaMedium({
  photo,
  selected,
  priority,
  prefetch = SHOULD_PREFETCH_ALL_LINKS,
  className,
  onVisible,
  debugColor,
  ...categories
}: {
  photo: Media
  selected?: boolean
  priority?: boolean
  prefetch?: boolean
  className?: string
  onVisible?: () => void
  debugColor?: boolean
} & MediaSetCategory) {
  const ref = useRef<HTMLAnchorElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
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
  const [playbackFallbackMediaId, setPlaybackFallbackMediaId] = useState<string>();
  const activeVideoSrc = playbackFallbackMediaId === photo.id && playbackSrc
    ? playbackSrc
    : (previewSrc ?? playbackSrc);
  const isUsingPlaybackFallback =
    Boolean(playbackSrc) &&
    playbackFallbackMediaId === photo.id &&
    playbackSrc !== previewSrc;

  useVisibility({
    ref,
    onVisible: () => {
      onVisible?.();
      if (isVideoMedia(photo)) {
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
  }, [shouldShowVideo, photo]);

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
                  loop={!isUsingPlaybackFallback}
                  autoPlay
                  preload="metadata"
                  src={activeVideoSrc}
                  onLoadedData={() => {
                    setVideoReadyMediaId(photo.id);
                  }}
                  onTimeUpdate={event => {
                    if (
                      isUsingPlaybackFallback &&
                      event.currentTarget.currentTime >= VIDEO_FALLBACK_PREVIEW_SECONDS
                    ) {
                      event.currentTarget.pause();
                    }
                  }}
                  onPlay={event => {
                    if (isUsingPlaybackFallback) {
                      event.currentTarget.currentTime = 0;
                    }
                  }}
                  onError={() => {
                    if (
                      playbackFallbackMediaId !== photo.id &&
                      activeVideoSrc === previewSrc &&
                      playbackSrc &&
                      playbackSrc !== previewSrc
                    ) {
                      setPlaybackFallbackMediaId(photo.id);
                      setVideoReadyMediaId(undefined);
                      return;
                    }
                    setVideoFailedMediaId(photo.id);
                  }}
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

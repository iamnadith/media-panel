'use client';

import {
  Media,
  altTextForMedia,
  doesMediaNeedBlurCompatibility,
  getMediaPosterUrl,
  getMediaPreviewUrl,
  getMediaAspectRatio,
  isVideoMedia,
} from '.';
import { MediaSetCategory } from '../category';
import ImageMedium from '@/components/image/ImageMedium';
import { clsx } from 'clsx/lite';
import { pathForMedia } from '@/app/path';
import { useRef, useState } from 'react';
import useVisibility from '@/utility/useVisibility';
import LinkWithStatus from '@/components/LinkWithStatus';
import Spinner from '@/components/Spinner';
import MediaColors from './color/MediaColors';
import useVideoPreviewLifecycle from './video-preview-lifecycle';
import useMediaPreload from './useMediaPreload';

export default function MediaMedium({
  photo,
  selected,
  priority,
  prefetch = false,
  className,
  onVisible,
  debugColor,
  enableVideoPreview = true,
  autoPreviewEnabled = true,
  hoverPreviewEnabled = false,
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
  autoPreviewEnabled?: boolean
  hoverPreviewEnabled?: boolean
} & MediaSetCategory) {
  const ref = useRef<HTMLAnchorElement>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [videoReadyMediaId, setVideoReadyMediaId] = useState<string>();
  const [videoFailedMediaId, setVideoFailedMediaId] = useState<string>();
  const [posterFailedMediaId, setPosterFailedMediaId] = useState<string>();
  const isVideoReady = videoReadyMediaId === photo.id;
  const hasVideoFailed = videoFailedMediaId === photo.id;
  const hasPosterFailed = posterFailedMediaId === photo.id;
  const posterSrc = getMediaPosterUrl(photo);
  const previewSrc = getMediaPreviewUrl(photo);
  const {
    isActive: isPreviewActive,
    isExiting: isPreviewExiting,
  } = useVideoPreviewLifecycle({
    ref,
    enabled: Boolean(
      isVideoMedia(photo) &&
      enableVideoPreview &&
      (autoPreviewEnabled || (hoverPreviewEnabled && isHovered)) &&
      previewSrc &&
      !hasVideoFailed,
    ),
    preloadUrl: previewSrc,
  });
  const shouldRenderPreview = isPreviewActive || isPreviewExiting;
  const isInPreloadRange = useMediaPreload({ ref });
  const shouldLoadPreviewImage = Boolean(priority) || isInPreloadRange;
  const shouldShowPoster = shouldLoadPreviewImage &&
    (!isPreviewActive || !isVideoReady);

  useVisibility({
    ref,
    onVisible,
  });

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
      onPointerEnter={event => event.pointerType === 'mouse' && setIsHovered(true)}
      onPointerLeave={() => setIsHovered(false)}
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
              {posterSrc && !hasPosterFailed && shouldShowPoster
                ? <img
                  src={posterSrc}
                  alt={altTextForMedia(photo)}
                  className="w-full h-full object-cover"
                  loading={priority ? 'eager' : 'lazy'}
                  fetchPriority={priority ? 'high' : 'auto'}
                  onError={() => setPosterFailedMediaId(photo.id)}
                />
                : shouldShowPoster && <div className="absolute inset-0 bg-black" />}
              {shouldRenderPreview && previewSrc && !hasVideoFailed && (
                <video
                  className={clsx(
                    'absolute inset-0 w-full h-full object-cover',
                  )}
                  poster={posterSrc}
                  playsInline
                  muted
                  loop
                  autoPlay
                  disablePictureInPicture
                  disableRemotePlayback
                  preload="auto"
                  src={previewSrc}
                  onLoadedData={() => {
                    setVideoReadyMediaId(photo.id);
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
            : shouldLoadPreviewImage
              ? <ImageMedium
              src={photo.url}
              aspectRatio={photo.aspectRatio}
              blurDataURL={photo.blurData}
              blurCompatibilityMode={doesMediaNeedBlurCompatibility(photo)}
              className="flex object-cover w-full h-full"
              classNameImage="object-cover w-full h-full"
              alt={altTextForMedia(photo)}
              priority={priority}
              loading="eager"
              fetchPriority={priority ? 'high' : 'low'}
              showLoadingIndicator
            />
              : <div className="w-full h-full bg-black/5" />}
        </div>}
    </LinkWithStatus>
  );
};

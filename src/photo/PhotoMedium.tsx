'use client';

import {
  Photo,
  altTextForPhoto,
  doesPhotoNeedBlurCompatibility,
  getMediaAspectRatio,
  isVideoMedia,
} from '.';
import { PhotoSetCategory } from '../category';
import ImageMedium from '@/components/image/ImageMedium';
import { clsx } from 'clsx/lite';
import { pathForPhoto } from '@/app/path';
import { SHOULD_PREFETCH_ALL_LINKS } from '@/app/config';
import { useRef } from 'react';
import useVisibility from '@/utility/useVisibility';
import LinkWithStatus from '@/components/LinkWithStatus';
import Spinner from '@/components/Spinner';
import PhotoColors from './color/PhotoColors';
import { useEffect, useState } from 'react';
import { LuPlay } from 'react-icons/lu';

export default function PhotoMedium({
  photo,
  selected,
  priority,
  prefetch = SHOULD_PREFETCH_ALL_LINKS,
  className,
  onVisible,
  debugColor,
  ...categories
}: {
  photo: Photo
  selected?: boolean
  priority?: boolean
  prefetch?: boolean
  className?: string
  onVisible?: () => void
  debugColor?: boolean
} & PhotoSetCategory) {
  const ref = useRef<HTMLAnchorElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isVideoReady, setIsVideoReady] = useState(false);
  const [shouldShowVideo, setShouldShowVideo] = useState(false);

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
      setIsVideoReady(false);
      setShouldShowVideo(false);
    },
  });

  useEffect(() => {
    setIsVideoReady(false);
  }, [photo.id]);

  useEffect(() => {
    if (shouldShowVideo && isVideoMedia(photo) && videoRef.current) {
      videoRef.current.play().catch(() => {});
    }
  }, [shouldShowVideo, photo]);

  return (
    <LinkWithStatus
      ref={ref}
      href={pathForPhoto({ photo, ...categories })}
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
              <PhotoColors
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
              {/* Base poster image to prevent black flash */}
              <img
                src={photo.posterUrl ?? photo.url}
                alt={altTextForPhoto(photo)}
                className="w-full h-full object-cover"
                loading="lazy"
              />
              {/* Overlay video fades in once ready */}
              {shouldShowVideo && (
                <video
                  ref={videoRef}
                  className={clsx(
                    'absolute inset-0 w-full h-full object-cover',
                    'transition-opacity duration-200',
                    isVideoReady ? 'opacity-100' : 'opacity-0',
                  )}
                  poster={photo.posterUrl ?? photo.url}
                  playsInline
                  muted
                  loop
                  preload="metadata"
                  src={photo.previewUrl ?? photo.url}
                  onLoadedData={() => {
                    setIsVideoReady(true);
                  }}
                />
              )}
              <div
                className={clsx(
                  'absolute inset-0 pointer-events-none',
                  'transition-opacity duration-200',
                  isVideoReady ? 'opacity-0 group-hover:opacity-20' : 'opacity-100',
                  'bg-gradient-to-b from-black/30 via-black/10 to-black/40',
                )}
              />
              {/* Removed top-left video label */}
            </div>
            : <ImageMedium
              src={photo.url}
              aspectRatio={photo.aspectRatio}
              blurDataURL={photo.blurData}
              blurCompatibilityMode={doesPhotoNeedBlurCompatibility(photo)}
              className="flex object-cover w-full h-full"
              classNameImage="object-cover w-full h-full"
              alt={altTextForPhoto(photo)}
              priority={priority}
            />}
        </div>}
    </LinkWithStatus>
  );
};



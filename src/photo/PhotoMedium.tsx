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
  const [showPreview, setShowPreview] = useState(false);

  useVisibility({ ref, onVisible });
  useVisibility({
    ref: videoRef,
    onHidden: () => {
      if (videoRef.current) {
        videoRef.current.pause();
        videoRef.current.currentTime = 0;
      }
      setShowPreview(false);
      setIsVideoReady(false);
    },
  });

  useEffect(() => {
    setIsVideoReady(false);
  }, [photo.id]);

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
              onMouseEnter={() => setShowPreview(true)}
              onMouseLeave={() => {
                if (videoRef.current) {
                  videoRef.current.pause();
                  videoRef.current.currentTime = 0;
                }
                setShowPreview(false);
                setIsVideoReady(false);
              }}
            >
              {showPreview
                ? <video
                    ref={videoRef}
                    className="w-full h-full object-cover"
                    poster={photo.posterUrl ?? photo.url}
                    playsInline
                    muted
                    loop
                    preload="none"
                    src={photo.previewUrl ?? photo.url}
                    onLoadedData={() => {
                      setIsVideoReady(true);
                      videoRef.current?.play().catch(() => {});
                    }}
                  />
                : <ImageMedium
                    src={photo.posterUrl ?? photo.url}
                    aspectRatio={photo.aspectRatio}
                    blurDataURL={photo.blurData}
                    blurCompatibilityMode={doesPhotoNeedBlurCompatibility(photo)}
                    className="flex object-cover w-full h-full"
                    classNameImage="object-cover w-full h-full"
                    alt={altTextForPhoto(photo)}
                    priority={priority}
                  />}
              <div
                className={clsx(
                  'absolute inset-0 pointer-events-none',
                  'transition-opacity duration-200',
                  isVideoReady ? 'opacity-0 group-hover:opacity-20' : 'opacity-100',
                  'bg-gradient-to-b from-black/30 via-black/10 to-black/40',
                )}
              />
              <div className={clsx(
                'absolute top-2 left-2',
                'flex items-center gap-1',
                'px-2 py-1 rounded-full',
                'bg-black/60 text-white text-xs font-medium',
                'backdrop-blur-sm',
              )}>
                <LuPlay size={12} className="translate-y-[0.5px]" />
                <span>Video</span>
              </div>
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


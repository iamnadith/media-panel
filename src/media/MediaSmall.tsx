import {
  Media,
  altTextForMedia,
  doesMediaNeedBlurCompatibility,
  getMediaPosterUrl,
  getMediaPlaybackUrl,
  getMediaPreviewUrl,
  getMediaAspectRatio,
  isVideoMedia,
} from '.';
import { MediaSetCategory } from '../category';
import ImageSmall from '@/components/image/ImageSmall';
import { IMAGE_WIDTH_SMALL } from '@/components/image';
import Link from 'next/link';
import { clsx } from 'clsx/lite';
import { pathForMedia } from '@/app/path';
import { SHOULD_PREFETCH_ALL_LINKS } from '@/app/config';
import { useRef, useState } from 'react';
import useVisibility from '@/utility/useVisibility';
import { LuPlay } from 'react-icons/lu';

export default function MediaSmall({
  photo,
  selected,
  className,
  prefetch = SHOULD_PREFETCH_ALL_LINKS,
  onVisible,
  showStatusOverlay = true,
  ...categories
}: {
  photo: Media
  selected?: boolean
  className?: string
  prefetch?: boolean
  onVisible?: () => void
  showStatusOverlay?: boolean
} & MediaSetCategory) {
  const ref = useRef<HTMLAnchorElement>(null);

  useVisibility({ ref, onVisible });

  const isVideo = isVideoMedia(photo);
  const posterSrc = getMediaPosterUrl(photo);
  const videoSrc = isVideo
    ? (getMediaPreviewUrl(photo) ?? getMediaPlaybackUrl(photo))
    : undefined;
  const [isVideoReady, setIsVideoReady] = useState(false);
  const [hasVideoFailed, setHasVideoFailed] = useState(false);
  const [hasPosterFailed, setHasPosterFailed] = useState(false);
  const statusLabel = isVideo &&
    photo.transcodeStatus &&
    photo.transcodeStatus !== 'ready' &&
    photo.transcodeStatus !== 'failed'
    ? photo.transcodeStatus
    : undefined;

  return (
    <Link
      ref={ref}
      href={pathForMedia({ photo, ...categories })}
      className={clsx(
        className,
        'active:brightness-75',
        selected && 'brightness-50',
        'min-w-[50px]',
        'rounded-[3px] overflow-hidden',
        'border-main',
      )}
      prefetch={prefetch}
    >
      {isVideo
        ? <div
          className={clsx(
            'relative',
            'bg-black flex items-center justify-center',
          )}
          style={{
            aspectRatio: getMediaAspectRatio(photo),
            width: IMAGE_WIDTH_SMALL,
          }}
        >
          {posterSrc && !hasPosterFailed
            ? <img
              src={posterSrc}
              alt={altTextForMedia(photo)}
              className="w-full h-full object-cover"
              loading="lazy"
              onError={() => setHasPosterFailed(true)}
            />
            : <div className="absolute inset-0 bg-black" />}
          {videoSrc && !hasVideoFailed &&
            <video
              src={videoSrc}
              className={clsx(
                'absolute inset-0 w-full h-full object-cover',
                'transition-opacity duration-200',
                isVideoReady ? 'opacity-100' : 'opacity-0',
              )}
              preload="metadata"
              playsInline
              muted
              loop
              autoPlay
              onLoadedData={() => setIsVideoReady(true)}
              onError={() => setHasVideoFailed(true)}
            />}
          <div className="absolute inset-0 bg-black/20" />
          <span className={clsx(
            'absolute inset-0 flex items-center justify-center',
            'text-white',
          )}>
            <LuPlay size={16} className="drop-shadow" />
          </span>
          {showStatusOverlay && statusLabel &&
            <span className={clsx(
              'absolute left-1 top-1',
              'rounded-sm px-1 py-0.5',
              'text-[8px] font-medium uppercase leading-none',
              'bg-black/70 text-white',
            )}>
              {statusLabel}
            </span>}
        </div>
        : <ImageSmall
          src={photo.url}
          aspectRatio={photo.aspectRatio}
          blurDataURL={photo.blurData}
          blurCompatibilityMode={doesMediaNeedBlurCompatibility(photo)}
          alt={altTextForMedia(photo)}
        />}
    </Link>
  );
};

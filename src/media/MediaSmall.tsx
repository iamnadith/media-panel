import {
  Media,
  altTextForMedia,
  doesMediaNeedBlurCompatibility,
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
import { useRef } from 'react';
import useVisibility from '@/utility/useVisibility';
import { LuPlay } from 'react-icons/lu';

export default function MediaSmall({
  photo,
  selected,
  className,
  prefetch = SHOULD_PREFETCH_ALL_LINKS,
  onVisible,
  ...categories
}: {
  photo: Media
  selected?: boolean
  className?: string
  prefetch?: boolean
  onVisible?: () => void
} & MediaSetCategory) {
  const ref = useRef<HTMLAnchorElement>(null);

  useVisibility({ ref, onVisible });

  const isVideo = isVideoMedia(photo);
  const posterSrc = isVideo ? photo.posterUrl : photo.url;
  const videoSrc = isVideo ? (photo.previewUrl ?? photo.url) : undefined;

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
          {posterSrc
            ? <img
              src={posterSrc}
              alt={altTextForMedia(photo)}
              className="w-full h-full object-cover"
              loading="lazy"
            />
            : <video
              src={videoSrc}
              className="w-full h-full object-cover"
              preload="auto"
              playsInline
              muted
            />
          }
          <div className="absolute inset-0 bg-black/20" />
          <span className={clsx(
            'absolute inset-0 flex items-center justify-center',
            'text-white',
          )}>
            <LuPlay size={16} className="drop-shadow" />
          </span>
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

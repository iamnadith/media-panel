import {
  Photo,
  altTextForPhoto,
  doesPhotoNeedBlurCompatibility,
  getMediaAspectRatio,
  isVideoMedia,
} from '.';
import { PhotoSetCategory } from '../category';
import ImageSmall from '@/components/image/ImageSmall';
import { IMAGE_WIDTH_SMALL } from '@/components/image';
import Link from 'next/link';
import { clsx } from 'clsx/lite';
import { pathForPhoto } from '@/app/path';
import { SHOULD_PREFETCH_ALL_LINKS } from '@/app/config';
import { useRef } from 'react';
import useVisibility from '@/utility/useVisibility';
import { LuPlay } from 'react-icons/lu';

export default function PhotoSmall({
  photo,
  selected,
  className,
  prefetch = SHOULD_PREFETCH_ALL_LINKS,
  onVisible,
  ...categories
}: {
  photo: Photo
  selected?: boolean
  className?: string
  prefetch?: boolean
  onVisible?: () => void
} & PhotoSetCategory) {
  const ref = useRef<HTMLAnchorElement>(null);

  useVisibility({ ref, onVisible });

  const isVideo = isVideoMedia(photo);
  const posterSrc = isVideo ? photo.posterUrl : photo.url;

  return (
    <Link
      ref={ref}
      href={pathForPhoto({ photo, ...categories })}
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
              alt={altTextForPhoto(photo)}
              className="w-full h-full object-cover"
              loading="lazy"
            />
            : <div className="flex items-center justify-center w-full h-full text-white/70 text-xs uppercase tracking-wide">
              Video
            </div>}
          <div className="absolute inset-0 bg-black/20" />
          <span className="absolute inset-0 flex items-center justify-center text-white">
            <LuPlay size={16} className="drop-shadow" />
          </span>
        </div>
        : <ImageSmall
          src={photo.url}
          aspectRatio={photo.aspectRatio}
          blurDataURL={photo.blurData}
          blurCompatibilityMode={doesPhotoNeedBlurCompatibility(photo)}
          alt={altTextForPhoto(photo)}
        />}
    </Link>
  );
};

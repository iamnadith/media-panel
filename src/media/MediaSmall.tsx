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
import ImageWithFallback from '@/components/image/ImageWithFallback';
import { IMAGE_WIDTH_SMALL } from '@/components/image';
import Link from 'next/link';
import { clsx } from 'clsx/lite';
import { pathForMedia } from '@/app/path';
import { SHOULD_PREFETCH_ALL_LINKS } from '@/app/config';
import { useRef, useState } from 'react';
import useVisibility from '@/utility/useVisibility';
import { LuPlay } from 'react-icons/lu';

const VIDEO_FALLBACK_PREVIEW_SECONDS = 30;

export default function MediaSmall({
  photo,
  selected,
  className,
  prefetch = SHOULD_PREFETCH_ALL_LINKS,
  onVisible,
  thumbnailAspectRatio,
  ...categories
}: {
  photo: Media
  selected?: boolean
  className?: string
  prefetch?: boolean
  onVisible?: () => void
  thumbnailAspectRatio?: number
} & MediaSetCategory) {
  const ref = useRef<HTMLAnchorElement>(null);

  useVisibility({ ref, onVisible });

  const isVideo = isVideoMedia(photo);
  const posterSrc = getMediaPosterUrl(photo);
  const previewSrc = getMediaPreviewUrl(photo);
  const playbackSrc = getMediaPlaybackUrl(photo);
  const [videoReadyMediaId, setVideoReadyMediaId] = useState<string>();
  const [videoFailedMediaId, setVideoFailedMediaId] = useState<string>();
  const [posterFailedMediaId, setPosterFailedMediaId] = useState<string>();
  const [playbackFallbackMediaId, setPlaybackFallbackMediaId] = useState<string>();
  const aspectRatio = thumbnailAspectRatio ?? getMediaAspectRatio(photo);
  const activeVideoSrc = playbackFallbackMediaId === photo.id && playbackSrc
    ? playbackSrc
    : isVideo
      ? (previewSrc ?? playbackSrc)
      : undefined;
  const isUsingPlaybackFallback =
    Boolean(playbackSrc) &&
    playbackFallbackMediaId === photo.id &&
    playbackSrc !== previewSrc;
  const isVideoReady = videoReadyMediaId === photo.id;
  const hasVideoFailed = videoFailedMediaId === photo.id;
  const hasPosterFailed = posterFailedMediaId === photo.id;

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
            aspectRatio,
            width: IMAGE_WIDTH_SMALL,
          }}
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
          {activeVideoSrc && !hasVideoFailed &&
            <video
              src={activeVideoSrc}
              className={clsx(
                'absolute inset-0 w-full h-full object-cover',
                'transition-opacity duration-200',
                isVideoReady ? 'opacity-100' : 'opacity-0',
              )}
              preload="metadata"
              playsInline
              muted
              loop={!isUsingPlaybackFallback}
              autoPlay
              onLoadedData={() => setVideoReadyMediaId(photo.id)}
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
            />}
          <div className="absolute inset-0 bg-black/20" />
          <span className={clsx(
            'absolute inset-0 flex items-center justify-center',
            'text-white',
          )}>
            <LuPlay size={16} className="drop-shadow" />
          </span>
        </div>
        : thumbnailAspectRatio
          ? <div
            className="overflow-hidden bg-black"
            style={{
              aspectRatio,
              width: IMAGE_WIDTH_SMALL,
            }}
          >
            <ImageWithFallback
              src={photo.url}
              width={IMAGE_WIDTH_SMALL}
              height={Math.round(IMAGE_WIDTH_SMALL / aspectRatio)}
              blurDataURL={photo.blurData}
              blurCompatibilityLevel={
                doesMediaNeedBlurCompatibility(photo) ? 'high' : 'none'
              }
              className="w-full h-full"
              classNameImage="object-cover w-full h-full"
              alt={altTextForMedia(photo)}
            />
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

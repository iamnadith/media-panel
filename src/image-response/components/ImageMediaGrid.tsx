/* eslint-disable jsx-a11y/alt-text */

import { Media, getMediaPosterUrl, isVideoMedia } from '@/media';
import { NextImageSize } from '@/platforms/next-image';
import { IS_PREVIEW } from '@/app/config';
import {
  doAllMediaHaveOptimizedFiles,
  getOptimizedMediaUrl,
} from '@/media/storage';

export default async function ImageMediaGrid({
  photos,
  width,
  widthArbitrary,
  height,
  imagePosition = 'center',
  gap = 0,
  imageStyle,
}: ({
  photos: Media[]
  height: number
  imagePosition?: 'center' | 'top'
  gap?: number
  imageStyle?: React.CSSProperties
} & (
  { width: NextImageSize, widthArbitrary?: undefined } |
  { width?: undefined, widthArbitrary: number }
))) {
  let count = photos.length;
  if (photos.length >= 12) { count = 12; }
  else if (photos.length >= 6) { count = 6; }
  else if (photos.length >= 4) { count = 4; }

  const hasSplitLayout = count === 3;

  const nextImageWidth: NextImageSize = count <= 2
    ? width ?? 1080
    : 640;

  let rows = 1;
  if (count > 12) { rows = 4; }
  else if (count > 6) { rows = 3; }
  else if (count >= 3) { rows = 2; }

  const imagesPerRow = Math.round(count / rows);

  const cellWidth = (
    (width ?? widthArbitrary) / imagesPerRow -
    (imagesPerRow - 1) * gap / (imagesPerRow)
  );
  const cellHeight= height / rows -
    (rows - 1) * gap / rows;

  const doOptimizedFilesExist = await doAllMediaHaveOptimizedFiles(photos);

  const renderMedia = (photo: Media, width: number, height: number) => {
    const isVideo = isVideoMedia(photo);
    const posterSrc = getMediaPosterUrl(photo);

    if (isVideo && !posterSrc) {
      return (
        <div
          key={photo.id}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width,
            height,
            backgroundColor: '#111',
            color: '#fff',
            fontSize: 18,
            fontWeight: 600,
            letterSpacing: 1,
            textTransform: 'uppercase',
          }}
        >
          Video
        </div>
      );
    }

    return (
      <div
        key={photo.id}
        style={{
          display: 'flex',
          width,
          height,
          overflow: 'hidden',
          filter: 'saturate(1.1)',
        }}
      >
        <img {...{
          src: isVideo
            ? posterSrc
            : getOptimizedMediaUrl({
              imageUrl: photo.url,
              size: nextImageWidth,
              addBypassSecret: IS_PREVIEW,
              compatibilityMode: !doOptimizedFilesExist,
            }),
          style: {
            ...imageStyle,
            width: '100%',
            ...imagePosition === 'center' && {
              height: '100%',
            },
            objectFit: 'cover',
          },
        }} />
      </div>
    );
  };

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'center',
        gap,
      }}
    >
      {hasSplitLayout
        ? <>
          {/* Large image (L) */}
          <div style={{
            display: 'flex',
            width: cellWidth,
            height: cellHeight * 2,
          }}>
            {renderMedia(photos[0], cellWidth, cellHeight * 2)}
          </div>
          {/* Small images (R) */}
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            width: cellWidth,
            height: cellHeight,
          }}>
            {photos.slice(1).map(photo =>
              renderMedia(photo, cellWidth, cellHeight),
            )}
          </div>
        </>
        : photos.slice(0, count).map(photo =>
          renderMedia(photo, cellWidth, cellHeight),
        )}
    </div>
  );
}

'use client';

import {
  Media,
  descriptionForMedia,
  titleForMedia,
} from '@/media';
import { MediaSetCategory } from '../category';
import { pathForMedia, pathForMediaImage } from '@/app/path';
import OGTile, { OGTilePropsCore } from '@/components/og/OGTile';

export default function MediaOGTile({
  photo,
  riseOnHover,
  retryTime,
  onVisible,
  ...categories
}: {
  photo: Media
} & MediaSetCategory & OGTilePropsCore) {
  return (
    <OGTile {...{
      title: (titleForMedia(photo) || '').toLocaleUpperCase(),
      description: descriptionForMedia(photo),
      path: pathForMedia({ photo, ...categories }),
      pathImage: pathForMediaImage(photo),
      ...(photo.mediaType === 'video' && (photo.previewUrl || photo.posterUrl)
        ? { videoSrc: photo.previewUrl || photo.url, poster: photo.posterUrl }
        : {}),
      riseOnHover,
      retryTime,
      onVisible,
    }} />
  );
};

import {
  descriptionForMedia,
  titleForMedia,
} from '@/media';
import { Metadata } from 'next/types';
import {
  absolutePathForMedia,
  absolutePathForMediaImage,
} from '@/app/path';
import MediaDetailPage from '@/media/MediaDetailPage';
import {
  getCollectionDetailNavigation,
  getCollectionDetailPrimary,
  resolveCollectionMediaDetail,
} from '@/media/collection-media-detail';
import { getMediaMetaCached } from '@/media/cache';

import {
  formatLensParams,
  getLensMediaFromParams,
  lensFromMedia,
  LensMediaProps,
} from '@/lens';

export async function generateMetadata({
  params,
}: LensMediaProps): Promise<Metadata> {
  const { photoId, make, model } = await getLensMediaFromParams(params);

  const photo = await getCollectionDetailPrimary(photoId);

  if (!photo) { return {}; }

  const title = titleForMedia(photo);
  const description = descriptionForMedia(photo);
  const descriptionHtml = descriptionForMedia(photo, true);
  const images = absolutePathForMediaImage(photo);
  const url = absolutePathForMedia({
    photo,
    lens: lensFromMedia(photo, { make, model }),
  });

  return {
    title,
    description: descriptionHtml,
    openGraph: {
      title,
      images,
      description,
      url,
    },
    twitter: {
      title,
      description,
      images,
      card: 'summary_large_image',
    },
  };
}

export default async function MediaLensPage({
  params,
}: LensMediaProps) {
  const { photoId, make, model } = await getLensMediaFromParams(params);

  const routeLens = formatLensParams({ make, model });
  const detail =
    await resolveCollectionMediaDetail(
      getCollectionDetailPrimary(photoId),
      getCollectionDetailNavigation(photoId, { lens: routeLens }, 'full'),
      getMediaMetaCached({ lens: routeLens }),
      photo => {
        const lens = lensFromMedia(photo, { make, model });
        const canonical = formatLensParams(lens);
        if (canonical.make !== routeLens.make || canonical.model !== routeLens.model) {
          return getMediaMetaCached({ lens });
        }
      },
    );

  const lens = lensFromMedia(detail.photo, { make, model });

  return (
    <MediaDetailPage {...{
      ...detail,
      lens,
    }} />
  );
}

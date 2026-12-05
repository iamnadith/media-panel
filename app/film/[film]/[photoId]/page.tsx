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

interface MediaFilmProps {
  params: Promise<{ photoId: string, film: string }>
}

export async function generateMetadata({
  params,
}: MediaFilmProps): Promise<Metadata> {
  const { photoId, film } = await params;

  const photo = await getCollectionDetailPrimary(photoId);

  if (!photo) { return {}; }

  const title = titleForMedia(photo);
  const description = descriptionForMedia(photo);
  const descriptionHtml = descriptionForMedia(photo, true);
  const images = absolutePathForMediaImage(photo);
  const url = absolutePathForMedia({ photo, film: film });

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

export default async function MediaFilmPage({
  params,
}: MediaFilmProps) {
  const { photoId, film } = await params;

  const detail =
    await resolveCollectionMediaDetail(
      getCollectionDetailPrimary(photoId),
      getCollectionDetailNavigation(photoId, { film }, 'full'),
      getMediaMetaCached({ film: film }),
    );

  return (
    <MediaDetailPage {...{
      ...detail,
      film: film,
    }} />
  );
}

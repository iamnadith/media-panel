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

interface MediaRecentsProps {
  params: Promise<{ photoId: string }>
}

export async function generateMetadata({
  params,
}: MediaRecentsProps): Promise<Metadata> {
  const { photoId } = await params;

  const photo = await getCollectionDetailPrimary(photoId);

  if (!photo) { return {}; }

  const title = titleForMedia(photo)?.toLocaleUpperCase();
  const description = descriptionForMedia(photo);
  const descriptionHtml = descriptionForMedia(photo, true);
  const images = absolutePathForMediaImage(photo);
  const url = absolutePathForMedia({ photo, recent: true });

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

export default async function MediaRecentsPage({
  params,
}: MediaRecentsProps) {
  const { photoId } = await params;

  const detail =
    await resolveCollectionMediaDetail(
      getCollectionDetailPrimary(photoId),
      getCollectionDetailNavigation(photoId, { recent: true }),
      () => getMediaMetaCached({ recent: true }),
    );

  return (
    <MediaDetailPage {...{
      ...detail,
      recent: true,
    }} />
  );
}

import {
  descriptionForMedia,
  titleForMedia,
} from '@/media';
import MediaDetailPage from '@/media/MediaDetailPage';
import {
  getCollectionDetailNavigation,
  getCollectionDetailPrimary,
  resolveCollectionMediaDetail,
} from '@/media/collection-media-detail';
import { getMediaMetaCached } from '@/media/cache';
import { absolutePathForMedia } from '@/app/path';
import { TAG_PRIVATE } from '@/tag';
import { Metadata } from 'next';

interface MediaTagProps {
  params: Promise<{ photoId: string }>
}

export async function generateMetadata({
  params,
}: MediaTagProps): Promise<Metadata> {
  const { photoId } = await params;

  const photo = await getCollectionDetailPrimary(photoId, 'only');

  if (!photo) { return {}; }

  const title = titleForMedia(photo);
  const description = descriptionForMedia(photo);
  const descriptionHtml = descriptionForMedia(photo, true);
  const url = absolutePathForMedia({ photo, tag: TAG_PRIVATE });

  return {
    title,
    description: descriptionHtml,
    openGraph: {
      title,
      description,
      url,
    },
    twitter: {
      title,
      description,
      card: 'summary_large_image',
    },
  };
}

export default async function MediaTagPrivatePage({
  params,
}: MediaTagProps) {
  const { photoId } = await params;

  const detail =
    await resolveCollectionMediaDetail(
      getCollectionDetailPrimary(photoId, 'only'),
      getCollectionDetailNavigation(photoId, { hidden: 'only' }),
      () => getMediaMetaCached({ hidden: 'only' }),
    );

  return (
    <MediaDetailPage {...{
      ...detail,
      tag: TAG_PRIVATE,
      shouldShare: false,
      includeFavoriteInAdminMenu: false,
    }} />
  );
}

import {
  descriptionForMedia,
  titleForMedia,
} from '@/media';
import { Metadata } from 'next/types';
import { redirect } from 'next/navigation';
import { isValidMediaYear } from '@/year';
import {
  PATH_ROOT,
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

interface MediaYearProps {
  params: Promise<{ photoId: string, year: string }>
}

export async function generateMetadata({
  params,
}: MediaYearProps): Promise<Metadata> {
  const { photoId, year } = await params;
  if (!isValidMediaYear(year)) { return {}; }

  const photo = await getCollectionDetailPrimary(photoId);

  if (!photo) { return {}; }

  const title = titleForMedia(photo);
  const description = descriptionForMedia(photo);
  const descriptionHtml = descriptionForMedia(photo, true);
  const images = absolutePathForMediaImage(photo);
  const url = absolutePathForMedia({ photo, year });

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

export default async function MediaYearPage({
  params,
}: MediaYearProps) {
  const { photoId, year } = await params;
  if (!isValidMediaYear(year)) { redirect(PATH_ROOT); }

  const detail =
    await resolveCollectionMediaDetail(
      getCollectionDetailPrimary(photoId),
      getCollectionDetailNavigation(photoId, { year }),
      getMediaMetaCached({ year: year }),
    );

  return (
    <MediaDetailPage {...{
      ...detail,
      year,
    }} />
  );
}

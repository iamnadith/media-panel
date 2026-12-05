import { descriptionForMedia, titleForMedia } from '@/media';
import { Metadata } from 'next/types';
import { absolutePathForMedia, absolutePathForMediaImage } from '@/app/path';
import MediaStringEntityDetailPage from '@/media/MediaStringEntityDetailPage';
import { getStringEntityDetailPrimary } from '@/media/stringEntityPage';

interface MediaStudioProps {
  params: Promise<{ photoId: string, studio: string }>
}

export async function generateMetadata({
  params,
}: MediaStudioProps): Promise<Metadata> {
  const { photoId, studio: studioParam } = await params;
  const studio = decodeURIComponent(studioParam);
  const photo = await getStringEntityDetailPrimary(photoId);

  if (!photo) { return {}; }

  const title = titleForMedia(photo);
  const description = descriptionForMedia(photo);
  const descriptionHtml = descriptionForMedia(photo, true);
  const images = absolutePathForMediaImage(photo);
  const url = absolutePathForMedia({ photo, studio });

  return {
    title,
    description: descriptionHtml,
    openGraph: { title, images, description, url },
    twitter: { title, description, images, card: 'summary_large_image' },
  };
}

export default async function MediaStudioPage({ params }: MediaStudioProps) {
  const { photoId, studio } = await params;
  return MediaStringEntityDetailPage({ photoId, entity: 'studio', value: decodeURIComponent(studio) });
}

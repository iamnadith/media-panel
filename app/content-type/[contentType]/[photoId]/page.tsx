import { descriptionForMedia, titleForMedia } from '@/media';
import { Metadata } from 'next/types';
import { absolutePathForMedia, absolutePathForMediaImage } from '@/app/path';
import MediaStringEntityDetailPage from '@/media/MediaStringEntityDetailPage';
import { getStringEntityDetailPrimary } from '@/media/stringEntityPage';

interface MediaContentTypeProps {
  params: Promise<{ photoId: string, contentType: string }>
}

export async function generateMetadata({
  params,
}: MediaContentTypeProps): Promise<Metadata> {
  const { photoId, contentType: contentTypeParam } = await params;
  const contentType = decodeURIComponent(contentTypeParam);
  const photo = await getStringEntityDetailPrimary(photoId);

  if (!photo) { return {}; }

  const title = titleForMedia(photo);
  const description = descriptionForMedia(photo);
  const descriptionHtml = descriptionForMedia(photo, true);
  const images = absolutePathForMediaImage(photo);
  const url = absolutePathForMedia({ photo, contentType });

  return {
    title,
    description: descriptionHtml,
    openGraph: { title, images, description, url },
    twitter: { title, description, images, card: 'summary_large_image' },
  };
}

export default async function MediaContentTypePage({ params }: MediaContentTypeProps) {
  const { photoId, contentType } = await params;
  return MediaStringEntityDetailPage({ photoId, entity: 'contentType', value: decodeURIComponent(contentType) });
}

import { descriptionForMedia, titleForMedia } from '@/media';
import { Metadata } from 'next/types';
import { absolutePathForMedia, absolutePathForMediaImage } from '@/app/path';
import MediaStringEntityDetailPage from '@/media/MediaStringEntityDetailPage';
import { getStringEntityDetailPrimary } from '@/media/stringEntityPage';

interface MediaCategoryProps {
  params: Promise<{ photoId: string, category: string }>
}

export async function generateMetadata({
  params,
}: MediaCategoryProps): Promise<Metadata> {
  const { photoId, category: categoryParam } = await params;
  const category = decodeURIComponent(categoryParam);
  const photo = await getStringEntityDetailPrimary(photoId);

  if (!photo) { return {}; }

  const title = titleForMedia(photo);
  const description = descriptionForMedia(photo);
  const descriptionHtml = descriptionForMedia(photo, true);
  const images = absolutePathForMediaImage(photo);
  const url = absolutePathForMedia({ photo, category });

  return {
    title,
    description: descriptionHtml,
    openGraph: { title, images, description, url },
    twitter: { title, description, images, card: 'summary_large_image' },
  };
}

export default async function MediaCategoryPage({ params }: MediaCategoryProps) {
  const { photoId, category } = await params;
  return MediaStringEntityDetailPage({ photoId, entity: 'category', value: decodeURIComponent(category) });
}

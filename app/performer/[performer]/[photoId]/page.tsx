import { descriptionForMedia, titleForMedia } from '@/media';
import { Metadata } from 'next/types';
import { absolutePathForMedia, absolutePathForMediaImage } from '@/app/path';
import MediaStringEntityDetailPage from '@/media/MediaStringEntityDetailPage';
import { getStringEntityDetailPrimary } from '@/media/stringEntityPage';

interface MediaPerformerProps {
  params: Promise<{ photoId: string, performer: string }>
}

export async function generateMetadata({
  params,
}: MediaPerformerProps): Promise<Metadata> {
  const { photoId, performer: performerParam } = await params;
  const performer = decodeURIComponent(performerParam);
  const photo = await getStringEntityDetailPrimary(photoId);

  if (!photo) { return {}; }

  const title = titleForMedia(photo);
  const description = descriptionForMedia(photo);
  const descriptionHtml = descriptionForMedia(photo, true);
  const images = absolutePathForMediaImage(photo);
  const url = absolutePathForMedia({ photo, performer });

  return {
    title,
    description: descriptionHtml,
    openGraph: { title, images, description, url },
    twitter: { title, description, images, card: 'summary_large_image' },
  };
}

export default async function MediaPerformerPage({ params }: MediaPerformerProps) {
  const { photoId, performer } = await params;
  return MediaStringEntityDetailPage({ photoId, entity: 'performer', value: decodeURIComponent(performer) });
}

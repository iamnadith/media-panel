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

interface MediaRecipeProps {
  params: Promise<{ photoId: string, recipe: string }>
}

export async function generateMetadata({
  params,
}: MediaRecipeProps): Promise<Metadata> {
  const { photoId, recipe: recipeFromParams } = await params;

  const recipe = decodeURIComponent(recipeFromParams);

  const photo = await getCollectionDetailPrimary(photoId);

  if (!photo) { return {}; }

  const title = titleForMedia(photo);
  const description = descriptionForMedia(photo);
  const descriptionHtml = descriptionForMedia(photo, true);
  const images = absolutePathForMediaImage(photo);
  const url = absolutePathForMedia({ photo, recipe });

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

export default async function MediaRecipePage({
  params,
}: MediaRecipeProps) {
  const { photoId, recipe: recipeFromParams } = await params;

  const recipe = decodeURIComponent(recipeFromParams);

  const detail =
    await resolveCollectionMediaDetail(
      getCollectionDetailPrimary(photoId),
      getCollectionDetailNavigation(photoId, { recipe }, 'full'),
      () => getMediaMetaCached({ recipe }),
    );

  return (
    <MediaDetailPage {...{
      ...detail,
      recipe,
    }} />
  );
}

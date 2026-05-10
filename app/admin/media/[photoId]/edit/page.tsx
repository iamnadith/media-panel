import { redirect } from 'next/navigation';
import {
  getMediaNoStore,
  getUniqueCategoriesCached,
  getUniqueFilmsCached,
  getUniqueRecipesCached,
  getUniqueTagsCached,
} from '@/media/cache';
import { PATH_ADMIN } from '@/app/path';
import MediaEditPageClient from '@/media/MediaEditPageClient';
import {
  AI_CONTENT_GENERATION_ENABLED,
  BLUR_ENABLED,
  IS_PREVIEW,
} from '@/app/config';
import { blurImageFromUrl, resizeImageFromUrl } from '@/media/server';
import {
  getOptimizedMediaUrlForManipulation,
  getStorageUrlsForMedia,
} from '@/media/storage';
import { getAlbumsWithMeta, getAlbumTitlesForMedia } from '@/album/query';

export default async function MediaEditPage({
  params,
}: {
  params: Promise<{ photoId: string }>
}) {
  const { photoId } = await params;

  const [
    photo,
    photoAlbumTitles,
    albums,
    uniqueTags,
    uniqueCategories,
    uniqueRecipes,
    uniqueFilms,
  ] = await Promise.all([
    getMediaNoStore(photoId, true),
    getAlbumTitlesForMedia(photoId),
    getAlbumsWithMeta(),
    getUniqueTagsCached(),
    getUniqueCategoriesCached(),
    getUniqueRecipesCached(),
    getUniqueFilmsCached(),
  ]);

  if (!photo) { redirect(PATH_ADMIN); }

  const photoStorageUrls = await getStorageUrlsForMedia(photo);

  const hasAiTextGeneration = AI_CONTENT_GENERATION_ENABLED;
  
  // Only generate image thumbnails when AI generation is enabled
  const imageThumbnailBase64 = AI_CONTENT_GENERATION_ENABLED
    ? await resizeImageFromUrl(
      getOptimizedMediaUrlForManipulation(photo.url, IS_PREVIEW),
    )
    : '';

  const blurData = BLUR_ENABLED
    ? await blurImageFromUrl(
      getOptimizedMediaUrlForManipulation(photo.url, IS_PREVIEW),
    )
    : '';

  return (
    <MediaEditPageClient {...{
      photo,
      photoStorageUrls,
      photoAlbumTitles,
      albums,
      uniqueTags,
      uniqueCategories,
      uniqueRecipes,
      uniqueFilms,
      hasAiTextGeneration,
      imageThumbnailBase64,
      blurData,
    }} />
  );
};


import { generateOgImageMetaForMedia } from '@/media';
import MediaEmptyState from '@/media/MediaEmptyState';
import { Metadata } from 'next/types';
import { cache } from 'react';
import MediaGridPage from '@/media/MediaGridPage';
import { getDataForCategoriesCached } from '@/category/cache';
import { NULL_CATEGORY_DATA } from '@/category/data';
import { getGridMediaPageCached, getMediaMetaCached } from '@/media/cache';
import type { SortBy, SortProps } from '@/media/sort';
import { getSortOptionsFromParams } from '@/media/sort/path';
import { getFeedQueryOptions } from '@/feed';
import { getShuffleFeedSeed } from '@/media/sort/shuffle-feed';

export const maxDuration = 60;

const getMediaPage = cache((sortBy: SortBy, sortWithPriority: boolean, shuffleSeed?: string) =>
  getGridMediaPageCached(getFeedQueryOptions({ isGrid: true, sortBy, sortWithPriority, shuffleSeed })));

export async function generateMetadata({
  params,
}: SortProps): Promise<Metadata> {
  const { sortBy, sortWithPriority } = await getSortOptionsFromParams(params);
  const { photos } = await getMediaPage(sortBy, sortWithPriority, await getShuffleFeedSeed(sortBy))
    .catch(() => ({ photos: [], hasMore: false }));
  return generateOgImageMetaForMedia(photos);
}

export default async function GridPage({ params }: SortProps) {
  const sortOptions = await getSortOptionsFromParams(params);
  const shuffleSeed = await getShuffleFeedSeed(sortOptions.sortBy);
  const { photos, hasMore, shuffleAfterId } = await getMediaPage(
    sortOptions.sortBy, sortOptions.sortWithPriority, shuffleSeed,
  );
  if (!photos.length) { return <MediaEmptyState />; }
  const photosCountWithExcludes = getMediaMetaCached()
    .then(({ count }) => count, () => 0);
  const categoryData = getDataForCategoriesCached().catch(() => NULL_CATEGORY_DATA);

  return <MediaGridPage {...{
    photos,
    photosCount: hasMore ? photos.length + 1 : photos.length,
    photosCountWithExcludes,
    initialHasMore: hasMore,
    initialShuffleAfterId: shuffleAfterId,
    ...sortOptions,
    shuffleSeed,
    categoryData,
  }} />;
}

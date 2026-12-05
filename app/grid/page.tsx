import { generateOgImageMetaForMedia } from '@/media';
import MediaEmptyState from '@/media/MediaEmptyState';
import { Metadata } from 'next/types';
import { cache } from 'react';
import MediaGridPage from '@/media/MediaGridPage';
import { getDataForCategoriesCached } from '@/category/cache';
import { NULL_CATEGORY_DATA } from '@/category/data';
import { getGridMediaPageCached, getMediaMetaCached } from '@/media/cache';
import { getFeedQueryOptions } from '@/feed';
import { getEffectiveMediaSortOptions } from '@/media/sort/preference';
import type { SortBy } from '@/media/sort';
import { getPathForSortBy } from '@/media/sort/path';
import { redirect } from 'next/navigation';

export const maxDuration = 60;

const getFeedMediaCached = cache((sortBy: SortBy, sortWithPriority: boolean) =>
  getGridMediaPageCached(getFeedQueryOptions({ isGrid: true, sortBy, sortWithPriority })));
const getEffectiveMediaSortOptionsCached = cache(getEffectiveMediaSortOptions);

export async function generateMetadata(): Promise<Metadata> {
  const { sortBy, sortWithPriority } = await getEffectiveMediaSortOptionsCached();
  if (sortBy === 'shuffle') { return generateOgImageMetaForMedia([]); }
  const { photos } = await getFeedMediaCached(sortBy, sortWithPriority)
    .catch(() => ({ photos: [], hasMore: false }));
  return generateOgImageMetaForMedia(photos);
}

export default async function GridPage({ searchParams }: PageProps<'/grid'>) {
  const sortOptions = await getEffectiveMediaSortOptionsCached();
  if (sortOptions.sortBy === 'shuffle') {
    redirect(getPathForSortBy('/grid', sortOptions.sortBy, await searchParams));
  }
  const { photos, hasMore } = await getFeedMediaCached(sortOptions.sortBy, sortOptions.sortWithPriority);
  if (!photos.length) { return <MediaEmptyState />; }
  // Give the first cards the database connection before starting sidebar aggregates.
  const photosCountWithExcludes = getMediaMetaCached()
    .then(({ count }) => count, () => 0);
  const categoryData = getDataForCategoriesCached().catch(() => NULL_CATEGORY_DATA);

  return <MediaGridPage {...{
    photos,
    photosCount: hasMore ? photos.length + 1 : photos.length,
    photosCountWithExcludes,
    initialHasMore: hasMore,
    ...sortOptions,
    categoryData,
  }} />;
}

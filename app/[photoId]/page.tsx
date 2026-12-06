import {
  RELATED_GRID_MEDIA_TO_SHOW,
  descriptionForMedia,
  titleForMedia,
  type Media,
} from '@/media';
import { Metadata } from 'next/types';
import {
  absolutePathForMedia,
  absolutePathForMediaImage,
  getMediaSearchQuery,
} from '@/app/path';
import MediaDetailPage from '@/media/MediaDetailPage';
import { getMediaDetailPrimary, getMediaNearIdCached } from '@/media/cache';
import { getEffectiveMediaSortOptions } from '@/media/sort/preference';
import { USER_DEFAULT_SORT_OPTIONS } from '@/app/config';
import { SORT_BY_OPTIONS, type SortBy } from '@/media/sort';
import { cache } from 'react';
import { getShuffleSeed } from '@/media/sort/shuffle';
import AppGrid from '@/components/AppGrid';

export const maxDuration = 60;
// Nearby cards and next/previous navigation depend on the signed-in account.
export const dynamic = 'force-dynamic';

const getEffectiveMediaSortOptionsCached = cache(getEffectiveMediaSortOptions);
const getPrimaryMedia = cache((photoId: string) => getMediaDetailPrimary(photoId)
  .catch(error => {
    console.error('Failed to load media detail', { photoId, error });
    return undefined;
  }));
const resolveDetailNavigation = async (searchParams: MediaProps['searchParams']) => {
  const { sort, query, shuffle } = await searchParams;
  const explicitSort = SORT_BY_OPTIONS.find(option => option.sortBy === sort)?.sortBy;
  const effectiveSortOptions = explicitSort
    ? USER_DEFAULT_SORT_OPTIONS
    : await getEffectiveMediaSortOptionsCached();
  const sortBy = explicitSort ?? effectiveSortOptions.sortBy;
  return {
    sortBy,
    shuffleSeed: await getShuffleSeed(sortBy, shuffle),
    sortWithPriority: effectiveSortOptions.sortWithPriority,
    query: getMediaSearchQuery(query),
  };
};

const getMediaNearIdCachedCached = cache((
  photoId: string,
  sortBy: SortBy,
  sortWithPriority: boolean,
  query: string | undefined,
  shuffleSeed: string | undefined,
) =>
  getMediaNearIdCached(
    photoId, {
      limit: (RELATED_GRID_MEDIA_TO_SHOW * 2) + 1,
      excludeFromFeeds: true,
      sortBy,
      sortWithPriority,
      query,
      ...(shuffleSeed && { shuffleSeed }),
    },
    () => getPrimaryMedia(photoId),
    'cards',
  ));

const loadDetailNavigation = async (
  photoId: string,
  searchParams: MediaProps['searchParams'],
) => {
  const { sortBy, sortWithPriority, query, shuffleSeed } =
    await resolveDetailNavigation(searchParams);
  const { photos, photosGrid } = await getMediaNearIdCachedCached(
    photoId, sortBy, sortWithPriority, query, shuffleSeed,
  );
  return { photos, photosGrid, sortBy, query, shuffleSeed };
};

interface MediaProps {
  params: Promise<{ photoId: string }>
  searchParams: Promise<{ sort?: string | string[], query?: string | string[], shuffle?: string | string[] }>
}

export async function generateMetadata({
  params,
}:MediaProps): Promise<Metadata> {
  const { photoId } = await params;
  const photo = await getPrimaryMedia(photoId);

  if (!photo) { return { robots: { index: false, follow: true } }; }

  const title = titleForMedia(photo)?.toLocaleUpperCase();
  const description = descriptionForMedia(photo);
  const descriptionHtml = descriptionForMedia(photo, true);
  const images = absolutePathForMediaImage(photo);
  const url = absolutePathForMedia({ photo });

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

export default async function MediaPage({
  params,
  searchParams,
}: MediaProps) {
  const { photoId } = await params;
  const primaryMedia = getPrimaryMedia(photoId);
  const detailNavigation = loadDetailNavigation(photoId, searchParams).catch(async error => {
    console.error('Failed to load detail navigation', { photoId, error });
    const photo = await primaryMedia;
    return { photos: photo ? [photo] : [], photosGrid: [] };
  });
  const photo = await primaryMedia;

  if (!photo) {
    // A deleted, hidden, or temporarily unavailable detail can still be a
    // valid history entry. Leave Back free to reach the preceding media.
    return <AppGrid contentMain={
      <p className="py-12 text-center text-medium">This media is unavailable.</p>
    } />;
  }

  return (
    <MediaDetailPage
      photo={photo}
      photos={[photo]}
      detailNavigation={detailNavigation}
    />
  );
}

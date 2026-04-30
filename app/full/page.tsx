import { generateOgImageMetaForMedia } from '@/media';
import MediaEmptyState from '@/media/MediaEmptyState';
import { Metadata } from 'next/types';
import { cache } from 'react';
import { getMedia } from '@/media/query';
import MediaFullPage from '@/media/MediaFullPage';
import { getMediaMetaCached } from '@/media/cache';
import { USER_DEFAULT_SORT_OPTIONS } from '@/app/config';
import { FEED_META_QUERY_OPTIONS, getFeedQueryOptions } from '@/feed';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const getMediaCached = cache(() => getMedia(getFeedQueryOptions({
  isGrid: false,
})));

export async function generateMetadata(): Promise<Metadata> {
  const photos = await getMediaCached()
    .catch(() => []);
  return generateOgImageMetaForMedia(photos);
}

export default async function FullPage() {
  const [
    photos,
    photosCount,
  ] = await Promise.all([
    getMediaCached()
      .catch(() => []),
    getMediaMetaCached(FEED_META_QUERY_OPTIONS)
      .then(({ count }) => count)
      .catch(() => 0),
  ]);

  return (
    photos.length > 0
      ? <MediaFullPage {...{
        photos,
        photosCount,
        ...USER_DEFAULT_SORT_OPTIONS,
      }} />
      : <MediaEmptyState />
  );
}

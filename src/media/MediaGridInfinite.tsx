'use client';

import { GRID_METADATA_FIRST_PAGE_SIZE, GRID_METADATA_PAGE_SIZE, Media } from '.';
import InfiniteMediaScroll from './InfiniteMediaScroll';
import MediaGrid from './MediaGrid';
import { ComponentProps, memo, useMemo } from 'react';
import { SortBy } from './sort';

const combineUniqueMedia = (initial: Media[], loaded: Media[]) => {
  const seenIds = new Set<string>();
  return [...initial, ...loaded].filter(photo => {
    if (seenIds.has(photo.id)) { return false; }
    seenIds.add(photo.id);
    return true;
  });
};

const EMPTY_INITIAL_MEDIA: Media[] = [];

const InfiniteMediaGridResults = memo(function InfiniteMediaGridResults({
  initialPhotos,
  photos,
  sortBy,
  query,
  ...categories
}: {
  initialPhotos: Media[]
  photos: Media[]
  sortBy?: SortBy
  query?: string
} & Omit<ComponentProps<typeof MediaGrid>, 'photos'>) {
  const combinedPhotos = useMemo(
    () => combineUniqueMedia(initialPhotos, photos),
    [initialPhotos, photos],
  );
  return <MediaGrid {...{
    photos: combinedPhotos,
    prioritizeInitialPosters: true,
    ...categories,
    sortBy,
    query,
  }} />;
});

export default function MediaGridInfinite({
  cacheKey,
  initialPhotos,
  initialOffset,
  sortBy,
  sortWithPriority,
  excludeFromFeeds,
  query,
  ...categories
}: {
  cacheKey: string
  initialPhotos?: Media[]
  initialOffset: number
  sortBy?: SortBy
  sortWithPriority?: boolean
  excludeFromFeeds?: boolean
  query?: string
} & Omit<ComponentProps<typeof MediaGrid>, 'photos'>) {
  return (
    <InfiniteMediaScroll
      cacheKey={cacheKey}
      // The server-rendered first page can be slightly older than the live
      // database while uploads are registering. Exclude those exact cards and
      // paginate the remaining result set from zero; offsetting the live set
      // by the stale first-page length otherwise overlaps one or two IDs, and
      // client dedupe leaves the appended bottom row short.
      initialOffset={initialPhotos?.length ? 0 : initialOffset}
      excludeIds={initialPhotos?.map(photo => photo.id)}
      itemsPerPage={GRID_METADATA_PAGE_SIZE}
      initialItemsPerPage={GRID_METADATA_FIRST_PAGE_SIZE}
      coalescePages
      autoLoadRemaining
      readPublicGridPage
      startImmediately
      sortBy={sortBy}
      sortWithPriority={sortWithPriority}
      excludeFromFeeds={excludeFromFeeds}
      query={query}
      // Mobile users can cross several rows in one swipe. Start the next
      // page early enough for the media query to finish before the current
      // batch ends. This only prefetches the metadata page; card images and
      // video decoders remain governed by their existing viewport queues.
      loadAheadViewports={4}
      restoreCachedPagesOnRemount
      {...categories}
    >
      {({ key, photos }) => <InfiniteMediaGridResults
        key={key}
        initialPhotos={initialPhotos ?? EMPTY_INITIAL_MEDIA}
        photos={photos}
        {...categories}
        sortBy={sortBy}
        query={query}
      />}
    </InfiniteMediaScroll>
  );
}

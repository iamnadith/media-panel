'use client';

import { GRID_METADATA_FIRST_PAGE_SIZE, GRID_METADATA_PAGE_SIZE, Media } from '.';
import InfiniteMediaScroll from './InfiniteMediaScroll';
import MediaGrid from './MediaGrid';
import { ComponentProps, memo, useCallback, useMemo } from 'react';
import { announceDetailNavigationStart } from './detail-navigation-status';
import { SortBy } from './sort';

const EMPTY_INITIAL_MEDIA: Media[] = [];

const InfiniteMediaGridResults = memo(function InfiniteMediaGridResults({
  photos,
  photoLayoutGroups,
  sortBy,
  shuffleSeed,
  query,
  onMediaNavigate,
  pauseForNavigation,
  ...categories
}: {
  photos: Media[]
  sortBy?: SortBy
  shuffleSeed?: string
  query?: string
  pauseForNavigation?: () => void
} & Omit<ComponentProps<typeof MediaGrid>, 'photos'>) {
  const navigate = useCallback(() => {
    announceDetailNavigationStart();
    pauseForNavigation?.();
    onMediaNavigate?.();
  }, [onMediaNavigate, pauseForNavigation]);
  return <MediaGrid {...{
    photos,
    photoLayoutGroups,
    prioritizeInitialPosters: true,
    ...categories,
    sortBy,
    shuffleSeed,
    query,
    onMediaNavigate: navigate,
  }} />;
});

export default function MediaGridInfinite({
  cacheKey,
  initialPhotos,
  initialOffset,
  initialShuffleAfterId,
  sortBy,
  shuffleSeed,
  sortWithPriority,
  excludeFromFeeds,
  query,
  ...categories
}: {
  cacheKey: string
  initialPhotos?: Media[]
  initialOffset: number
  initialShuffleAfterId?: string
  sortBy?: SortBy
  shuffleSeed?: string
  sortWithPriority?: boolean
  excludeFromFeeds?: boolean
  query?: string
} & Omit<ComponentProps<typeof MediaGrid>, 'photos' | 'photoLayoutGroups'>) {
  const excludeIds = useMemo(
    () => shuffleSeed ? undefined : initialPhotos?.map(photo => photo.id),
    [initialPhotos, shuffleSeed],
  );
  return (
    <InfiniteMediaScroll
      cacheKey={cacheKey}
      // The server-rendered first page can be slightly older than the live
      // database while uploads are registering. Exclude those exact cards and
      // paginate the remaining result set from zero; offsetting the live set
      // by the stale first-page length otherwise overlaps one or two IDs, and
      // client dedupe leaves the appended bottom row short. Shuffled pages
      // use the last ranked row as a cursor across catalog updates.
      initialOffset={shuffleSeed ? initialOffset : initialPhotos?.length ? 0 : initialOffset}
      initialShuffleAfterId={initialShuffleAfterId}
      excludeIds={excludeIds}
      itemsPerPage={GRID_METADATA_PAGE_SIZE}
      initialItemsPerPage={GRID_METADATA_FIRST_PAGE_SIZE}
      initialGridPhotos={initialPhotos ?? EMPTY_INITIAL_MEDIA}
      autoLoadRemaining
      publicPageView="grid"
      startImmediately
      sortBy={sortBy}
      shuffleSeed={shuffleSeed}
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
      {({ key, photos, photoLayoutGroups, initialViewportCardIndex, pauseForNavigation }) => <InfiniteMediaGridResults
        key={key}
        photos={photos}
        photoLayoutGroups={photoLayoutGroups}
        initialViewportCardIndex={initialViewportCardIndex}
        pauseForNavigation={pauseForNavigation}
        {...categories}
        sortBy={sortBy}
        shuffleSeed={shuffleSeed}
        query={query}
      />}
    </InfiniteMediaScroll>
  );
}

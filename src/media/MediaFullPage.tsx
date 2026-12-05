'use client';

import { Media } from '.';
import {
  INFINITE_SCROLL_FULL_INITIAL,
  INFINITE_SCROLL_FULL_MULTIPLE,
} from './loading-policy';
import MediaListLarge from './MediaListLarge';
import MediaListLargeInfinite from './MediaListLargeInfinite';
import { SortBy } from './sort';
import useMediaScrollRestoration from './useMediaScrollRestoration';
import { PATH_FULL_INFERRED } from '@/app/path';
import { useRef } from 'react';
import { useReportMediaFeedSort } from './sort/useMediaSortQuery';

export default function MediaFullPage({
  photos,
  photosCount,
  initialHasMore,
  initialShuffleAfterId,
  sortBy,
  sortWithPriority,
  shuffleSeed,
}:{
  photos: Media[]
  photosCount: number
  initialHasMore?: boolean
  initialShuffleAfterId?: string
  sortBy: SortBy
  sortWithPriority: boolean
  shuffleSeed?: string
}) {
  useReportMediaFeedSort(sortBy);
  const feedRef = useRef<HTMLDivElement>(null);
  const restoredEntry = useMediaScrollRestoration(
    `page-${PATH_FULL_INFERRED}`,
    false,
    initialHasMore === undefined
      ? photosCount <= photos.length
      : !initialHasMore,
    undefined,
    feedRef,
    shuffleSeed,
  );

  // The initial SQL batch can yield fewer cards after parsing and deduplication.
  const initialOffset = INFINITE_SCROLL_FULL_INITIAL;

  return (
    <div ref={feedRef} className="space-y-1" data-shuffle-feed={shuffleSeed}
      data-media-feed-sort={sortBy}>
      <MediaListLarge
        photos={photos}
        sortBy={sortBy}
        shuffleSeed={shuffleSeed}
        animate={!restoredEntry}
      />
      {(initialHasMore ?? photosCount > photos.length) &&
        <MediaListLargeInfinite
          key={shuffleSeed ?? sortBy}
          initialOffset={initialOffset}
          initialShuffleAfterId={initialShuffleAfterId}
          itemsPerPage={INFINITE_SCROLL_FULL_MULTIPLE}
          sortBy={sortBy}
          shuffleSeed={shuffleSeed}
          sortWithPriority={sortWithPriority}
          excludeFromFeeds
        />}
    </div>
  );
}

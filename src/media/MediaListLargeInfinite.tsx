'use client';

import { PATH_FULL_INFERRED } from '@/app/path';
import { FULL_LIST_LOAD_AHEAD_VIEWPORTS } from './loading-policy';
import InfiniteMediaScroll from './InfiniteMediaScroll';
import MediaListLarge from './MediaListLarge';
import { SortBy } from './sort';

export default function MediaListLargeInfinite({
  initialOffset,
  initialShuffleAfterId,
  itemsPerPage,
  sortBy,
  shuffleSeed,
  sortWithPriority,
  excludeFromFeeds,
}: {
  initialOffset: number
  initialShuffleAfterId?: string
  itemsPerPage: number
  sortBy: SortBy
  shuffleSeed?: string
  sortWithPriority: boolean
  excludeFromFeeds?: boolean
}) {
  return (
    <InfiniteMediaScroll
      cacheKey={`page-${PATH_FULL_INFERRED}`}
      initialOffset={initialOffset}
      initialShuffleAfterId={initialShuffleAfterId}
      itemsPerPage={itemsPerPage}
      sortBy={sortBy}
      shuffleSeed={shuffleSeed}
      sortWithPriority={sortWithPriority}
      excludeFromFeeds={excludeFromFeeds}
      wrapMoreButtonInGrid
      publicPageView="full"
      loadAheadViewports={FULL_LIST_LOAD_AHEAD_VIEWPORTS}
      restoreCachedPagesOnRemount
    >
      {({ key, photos, onLastMediaVisible, revalidateMedia }) =>
        <MediaListLarge
          key={key}
          photos={photos}
          sortBy={sortBy}
          shuffleSeed={shuffleSeed}
          animate={false}
          prioritizeInitialMedia={false}
          onLastMediaVisible={onLastMediaVisible}
          revalidateMedia={revalidateMedia}
        />}
    </InfiniteMediaScroll>
  );
}

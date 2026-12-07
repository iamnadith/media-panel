import { USER_DEFAULT_SORT_OPTIONS } from '@/app/config';
import { MediaQueryOptions } from '@/db';
import { INFINITE_SCROLL_GRID_INITIAL } from '../media';
import { INFINITE_SCROLL_FULL_INITIAL } from '../media/loading-policy';
import { SortBy } from '../media/sort';
import { FEED_MEDIA_REQUEST_LIMIT } from './programmatic';

const FEED_BASE_QUERY_OPTIONS: MediaQueryOptions = {
  excludeFromFeeds: true,
};

// Give the Grid more rows before hydration starts pagination. Its card
// window still limits the initial interactive tiles and image requests.
const GRID_FEED_INITIAL = process.env.NODE_ENV === 'development'
  ? INFINITE_SCROLL_GRID_INITIAL : 96;

// PAGE FEED QUERY OPTIONS

export const getFeedQueryOptions = ({
  isGrid,
  sortBy = USER_DEFAULT_SORT_OPTIONS.sortBy,
  sortWithPriority = USER_DEFAULT_SORT_OPTIONS.sortWithPriority,
  shuffleSeed,
}: {
  isGrid: boolean,
  sortBy?: SortBy,
  sortWithPriority?: boolean,
  shuffleSeed?: string,
}): MediaQueryOptions & { limit: number } => ({
  ...FEED_BASE_QUERY_OPTIONS,
  sortBy,
  sortWithPriority,
  ...(shuffleSeed && { shuffleSeed }),
  limit: isGrid
    ? GRID_FEED_INITIAL
    : INFINITE_SCROLL_FULL_INITIAL,
});

export const FEED_META_QUERY_OPTIONS: MediaQueryOptions = {
  ...FEED_BASE_QUERY_OPTIONS,
};

// APP OG IMAGE QUERY OPTIONS

export const APP_OG_IMAGE_QUERY_OPTIONS: MediaQueryOptions = {
  ...FEED_BASE_QUERY_OPTIONS,
  ...USER_DEFAULT_SORT_OPTIONS,
};

// PROGRAMMATIC FEED QUERY OPTIONS

export const PROGRAMMATIC_QUERY_OPTIONS: MediaQueryOptions = {
  ...FEED_BASE_QUERY_OPTIONS,
  sortBy: 'createdAt',
  limit: FEED_MEDIA_REQUEST_LIMIT,
};

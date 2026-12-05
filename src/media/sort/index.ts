export type NavSortControl = 'none' | 'toggle' | 'menu';

export const NAV_SORT_CONTROL_DEFAULT: NavSortControl = 'toggle';

export const getNavSortControlFromString = (
  navSortControl = '',
): NavSortControl => {
  switch (navSortControl.toLocaleLowerCase()) {
    case 'none': return 'none';
    case 'toggle': return 'toggle';
    case 'menu': return 'menu';
    default: return NAV_SORT_CONTROL_DEFAULT;
  }
};

export const SORT_BY_OPTIONS = [{
  sortBy: 'takenAt',
  configKey: 'taken-at',
}, {
  sortBy: 'takenAtAsc',
  configKey: 'taken-at-oldest-first',
}, {
  sortBy: 'createdAt',
  configKey: 'uploaded-at',
}, {
  sortBy: 'createdAtAsc',
  configKey: 'uploaded-at-oldest-first',
}, {
  sortBy: 'color',
  configKey: undefined,
}, {
  sortBy: 'colorAsc',
  configKey: undefined,
}, {
  sortBy: 'shuffle',
  configKey: undefined,
}] as const;

export type SortBy = (typeof SORT_BY_OPTIONS)[number]['sortBy'];

export const MEDIA_SORT_COOKIE = 'media-sort';

const orderedSortByType = {
  'taken-at': ['takenAt', 'takenAtAsc'],
  'uploaded-at': ['createdAt', 'createdAtAsc'],
  chromatic: ['color', 'colorAsc'],
} satisfies Record<string, [SortBy, SortBy]>;

export const getOrderedSortSelection = (pathname: string) => {
  const [, view, type, order, extra] = pathname.split('/');
  if ((view !== 'grid' && view !== 'full') || extra !== undefined ||
    (order !== 'ascending' && order !== 'descending') ||
    !Object.hasOwn(orderedSortByType, type)) { return; }
  const sorts = orderedSortByType[type as keyof typeof orderedSortByType];
  return { destination: `/${view}`, sortBy: sorts[order === 'ascending' ? 1 : 0] };
};

export const PRESERVE_SHUFFLE_ON_RELOAD_COOKIE = 'media-preserve-shuffle';
export const SHUFFLE_ROTATED_ON_RELOAD_COOKIE = 'media-shuffle-reloaded';
export const SHUFFLE_RELOAD_REQUEST_COOKIE = 'media-shuffle-reload-request';

export const isShuffleSeed = (value: unknown): value is string =>
  typeof value === 'string' && value.length === 32 && /^[a-f0-9]+$/.test(value);

export const DEFAULT_SORT_BY_OPTIONS = SORT_BY_OPTIONS
  .filter(({ configKey }) => configKey);

export const APP_DEFAULT_SORT_BY: SortBy = 'createdAt';

export type SortParams = Promise<{
  sortType: string
  sortOrder: string
}>

export interface SortProps {
  params: SortParams
}

export const getSortByFromString = (sortBy = ''): SortBy => {
  switch (sortBy) {
    case 'taken-at': return 'takenAt';
    case 'taken-at-oldest-first': return 'takenAtAsc';
    case 'uploaded-at': return 'createdAt';
    case 'uploaded-at-oldest-first': return 'createdAtAsc';
    case 'color': return 'color';
    case 'color-ascending': return 'colorAsc';
    default: return 'createdAt';
  }
};

export const isSortAscending = (sortBy: SortBy) =>
  sortBy === 'takenAtAsc' ||
  sortBy === 'createdAtAsc' ||
  sortBy === 'colorAsc';

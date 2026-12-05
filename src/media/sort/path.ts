// 'sort/path.ts' separate from 'sort/index.ts'
// to avoid circular dependencies

import {
  doesPathOfferSort as _doesPathOfferSort,
  PARAM_SORT_ORDER_ASCENDING,
  PARAM_SORT_ORDER_DESCENDING,
  PARAM_SORT_TYPE_COLOR,
  PARAM_SORT_TYPE_SHUFFLE,
  PARAM_SORT_TYPE_TAKEN_AT,
  PARAM_SORT_TYPE_UPLOADED_AT,
  PATH_FULL_INFERRED,
  PATH_GRID_INFERRED,
} from '@/app/path';
import { SORT_BY_OPTIONS, SortBy, SortParams } from '.';
import {
  USER_DEFAULT_SORT_BY,
  GRID_HOMEPAGE_ENABLED,
  USER_DEFAULT_SORT_WITH_PRIORITY,
} from '@/app/config';
import { AppTextState } from '@/i18n/state';

const getSortByComponents = (sortBy: SortBy): {
  sortType: string
  sortOrder: string
} => {
  switch (sortBy) {
    case 'takenAt': return {
      sortType: PARAM_SORT_TYPE_TAKEN_AT,
      sortOrder: PARAM_SORT_ORDER_DESCENDING,
    };
    case 'takenAtAsc': return {
      sortType: PARAM_SORT_TYPE_TAKEN_AT,
      sortOrder: PARAM_SORT_ORDER_ASCENDING,
    };
    case 'createdAt': return {
      sortType: PARAM_SORT_TYPE_UPLOADED_AT,
      sortOrder: PARAM_SORT_ORDER_DESCENDING,
    };
    case 'createdAtAsc': return {
      sortType: PARAM_SORT_TYPE_UPLOADED_AT,
      sortOrder: PARAM_SORT_ORDER_ASCENDING,
    };
    case 'color': return {
      sortType: PARAM_SORT_TYPE_COLOR,
      sortOrder: PARAM_SORT_ORDER_DESCENDING,
    };
    case 'colorAsc': return {
      sortType: PARAM_SORT_TYPE_COLOR,
      sortOrder: PARAM_SORT_ORDER_ASCENDING,
    };
    case 'shuffle': return {
      sortType: PARAM_SORT_TYPE_SHUFFLE,
      sortOrder: PARAM_SORT_ORDER_DESCENDING,
    };
  }
};

export const {
  sortType: DEFAULT_SORT_TYPE,
  sortOrder: DEFAULT_SORT_ORDER,
} = getSortByComponents(USER_DEFAULT_SORT_BY);

const _getSortOptionsFromParams = (
  sortType = DEFAULT_SORT_TYPE,
  sortOrder = DEFAULT_SORT_ORDER,
): {
  sortBy: SortBy
  sortWithPriority: boolean
} => {
  let sortBy: SortBy = 'takenAt';
  const isAscending = sortOrder === PARAM_SORT_ORDER_ASCENDING;
  switch (sortType) {
    case PARAM_SORT_TYPE_TAKEN_AT: {
      sortBy = isAscending
        ? 'takenAtAsc'
        : 'takenAt';
      break;
    }
    case PARAM_SORT_TYPE_UPLOADED_AT: {
      sortBy = isAscending
        ? 'createdAtAsc'
        : 'createdAt';
      break;
    }
    case PARAM_SORT_TYPE_COLOR: {
      sortBy = isAscending
        ? 'colorAsc'
        : 'color';
      break;
    }
    case PARAM_SORT_TYPE_SHUFFLE: sortBy = 'shuffle'; break;
  }
  return {
    sortBy,
    sortWithPriority: USER_DEFAULT_SORT_WITH_PRIORITY,
  };
};

export const getSortOptionsFromParams = async (
  params: SortParams,
): Promise<ReturnType<typeof _getSortOptionsFromParams>> => {
  const { sortType, sortOrder } = await params;
  return _getSortOptionsFromParams(sortType, sortOrder);
};

const getPathSortComponents = (pathname: string) => {
  const [_, gridOrFull, sortType, sortOrder] = pathname.split('/');
  const { sortBy } = _getSortOptionsFromParams(sortType, sortOrder);
  return {
    gridOrFull: gridOrFull || (GRID_HOMEPAGE_ENABLED
      ? 'grid'
      : 'full'
    ),
    sortType: sortType || DEFAULT_SORT_TYPE,
    sortOrder: sortBy === 'shuffle' ? PARAM_SORT_ORDER_DESCENDING : sortOrder || DEFAULT_SORT_ORDER,
    sortBy,
    hasExplicitSort: hasExplicitMediaSort(pathname),
  };
};

export const hasExplicitMediaSort = (pathname: string) => {
  const [, gridOrFull, sortType, sortOrder] = pathname.split('/');
  return (gridOrFull === 'grid' || gridOrFull === 'full') &&
    (sortType === PARAM_SORT_TYPE_SHUFFLE || Boolean(sortType && sortOrder));
};

export const getFeedSortByFromPath = (pathname: string): SortBy | undefined => {
  if (hasExplicitMediaSort(pathname)) {
    return getPathSortComponents(pathname).sortBy;
  }
  return pathname === '/' || pathname === '/grid' ||
    pathname === '/full' || pathname === PATH_GRID_INFERRED ||
    pathname === PATH_FULL_INFERRED
    ? USER_DEFAULT_SORT_BY
    : undefined;
};

export const getPathForSortBy = (
  pathname: string,
  sortBy: SortBy,
  searchParams?: Record<string, string | string[] | undefined>,
) => {
  const { gridOrFull } = getPathSortComponents(pathname);
  const { sortType, sortOrder } = getSortByComponents(sortBy);
  // Keep an explicitly selected sort canonical in the URL, including when it
  // matches the configured default. Bare /grid and /full remain the only
  // preference-resolving entry points.
  const path = sortBy === 'shuffle'
    ? `/${gridOrFull}/${sortType}`
    : `/${gridOrFull}/${sortType}/${sortOrder}`;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams ?? {})) {
    if (Array.isArray(value)) { value.forEach(item => query.append(key, item)); }
    else if (value !== undefined) { query.set(key, value); }
  }
  return query.size ? `${path}?${query}` : path;
};

export const getSortStateFromPath = (
  pathname: string,
  appText: AppTextState,
  sortQuery?: string | null,
) => {
  const doesPathOfferSort = _doesPathOfferSort(pathname);
  const committedSort = SORT_BY_OPTIONS.find(option => option.sortBy === sortQuery)?.sortBy;

  const {
    gridOrFull: _gridOrFull,
    sortType: pathSortType,
    sortOrder: pathSortOrder,
    sortBy: pathSortBy,
    hasExplicitSort,
  } = getPathSortComponents(pathname);
  const sortBy = doesPathOfferSort && !hasExplicitSort && committedSort
    ? committedSort : pathSortBy;
  const { sortType, sortOrder } = sortBy === pathSortBy
    ? { sortType: pathSortType, sortOrder: pathSortOrder }
    : getSortByComponents(sortBy);

  const isSortedByDefault = sortBy === USER_DEFAULT_SORT_BY;
  const sortOrderReversed = sortOrder === PARAM_SORT_ORDER_DESCENDING
    ? PARAM_SORT_ORDER_ASCENDING
    : PARAM_SORT_ORDER_DESCENDING;
  const isAscending = sortOrder === PARAM_SORT_ORDER_ASCENDING;
  const isTakenAt = sortType === PARAM_SORT_TYPE_TAKEN_AT;
  const isUploadedAt = sortType === PARAM_SORT_TYPE_UPLOADED_AT;
  const isColor = sortType === PARAM_SORT_TYPE_COLOR;
  const isShuffle = sortBy === 'shuffle';
  const orderableSortType = isShuffle ? DEFAULT_SORT_TYPE : sortType;

  const descendingLabel = isColor
    ? appText.sort.descending
    : appText.sort.newestFirst;

  const ascendingLabel = isColor
    ? appText.sort.ascending
    : appText.sort.oldestFirst;

  const getPath = ({
    gridOrFull = _gridOrFull,
    sortType,
    sortOrder,
  }: {
    gridOrFull?: string
    sortType: string
    sortOrder: string
  }) => {
    return `/${gridOrFull}/${sortType}/${sortOrder}`;
  };

  // Detail links carry their feed sort in the query. Other routes can let
  // the bare feeds resolve the account's saved sort.
  const viewSort = doesPathOfferSort
    ? hasExplicitSort || isShuffle ? sortBy : undefined
    : committedSort;
  const pathGrid = viewSort ? getPathForSortBy('/grid', viewSort) : '/grid';
  const pathFull = viewSort ? getPathForSortBy('/full', viewSort) : '/full';

  // Sort toggle path
  const pathSortToggle =
    getPath({ sortType: orderableSortType, sortOrder: sortOrderReversed });

  // Sort menu paths
  const pathDescending =
    getPath({ sortType: orderableSortType, sortOrder: PARAM_SORT_ORDER_DESCENDING });
  const pathAscending =
    getPath({ sortType: orderableSortType, sortOrder: PARAM_SORT_ORDER_ASCENDING });
  const pathTakenAt =
    getPath({ sortType: PARAM_SORT_TYPE_TAKEN_AT, sortOrder });
  const pathUploadedAt =
    getPath({ sortType: PARAM_SORT_TYPE_UPLOADED_AT, sortOrder });
  const pathColor =
    getPath({ sortType: PARAM_SORT_TYPE_COLOR, sortOrder });
  const pathShuffle = getPathForSortBy(pathname, 'shuffle');

  // Sort clear
  // Keep clearing explicit so the client persists the configured default to
  // the account. A bare preference-resolving route would immediately read the
  // previous saved custom sort and redirect back to it.
  const pathClearSort = getPath({
    sortType: DEFAULT_SORT_TYPE,
    sortOrder: DEFAULT_SORT_ORDER,
  });

  return {
    sortBy,
    hasExplicitSort,
    doesPathOfferSort,
    isSortedByDefault,
    isAscending,
    isTakenAt,
    isUploadedAt,
    isColor,
    isShuffle,
    descendingLabel,
    ascendingLabel,
    pathGrid,
    pathFull,
    pathDescending,
    pathAscending,
    pathTakenAt,
    pathUploadedAt,
    pathColor,
    pathShuffle,
    pathClearSort,
    pathSortToggle,
  };
};

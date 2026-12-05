import HomePage, {
  generateMetadata as generateHomeMetadata,
} from '../app/page';
import FullPage from '../app/full/page';
import SortedFullPage from '../app/full/[sortType]/[sortOrder]/page';
import GridPage from '../app/grid/page';
import SortedGridPage from '../app/grid/[sortType]/[sortOrder]/page';
import RecentsPage, {
  generateMetadata as generateRecentsMetadata,
} from '../app/recents/page';
import {
  getGridMediaPageCached,
  getMediaCached,
  getMediaMetaCached,
  getMediaPageCached,
} from '../src/media/cache';
import { getMedia } from '../src/media/query';
import type { Media } from '../src/media';
import MediaEmptyState from '../src/media/MediaEmptyState';
import { getDataForCategoriesCached } from '../src/category/cache';
import { NULL_CATEGORY_DATA } from '../src/category/data';
import { getEffectiveMediaSortOptions } from '@/media/sort/preference';

jest.mock('next/server', () => ({ connection: async () => {} }));
jest.mock('../src/app/config', () => ({
  GRID_HOMEPAGE_ENABLED: true,
  USER_DEFAULT_SORT_BY: 'takenAt',
}));
jest.mock('../src/app/path', () => ({ PATH_ROOT: '/' }));
jest.mock('../src/media', () => ({
  generateOgImageMetaForMedia: () => ({}),
  INFINITE_SCROLL_GRID_INITIAL: 24,
}));
jest.mock('../src/feed/programmatic', () => ({ FEED_MEDIA_REQUEST_LIMIT: 40 }));
jest.mock('../src/category/cache', () => ({
  getDataForCategoriesCached: jest.fn(async () => ({})),
}));
jest.mock('../src/category/data', () => ({ NULL_CATEGORY_DATA: {} }));
jest.mock('../src/media/cache', () => ({
  getGridMediaPageCached: jest.fn(),
  getMediaCached: jest.fn(),
  getMediaMetaCached: jest.fn(),
  getMediaPageCached: jest.fn(),
}));
jest.mock('../src/media/query', () => ({ getMedia: jest.fn() }));
jest.mock('../src/media/MediaEmptyState', () => () => null);
jest.mock('../src/media/MediaFullPage', () => () => null);
jest.mock('../src/media/MediaGridPage', () => () => null);
jest.mock('../src/recents/RecentsOverview', () => () => null);
jest.mock('../src/i18n/state/server', () => ({ getAppText: jest.fn() }));
jest.mock('../src/media/sort/preference', () => ({
  getEffectiveMediaSortOptions: jest.fn(async () => ({
    sortBy: 'takenAt',
    sortWithPriority: false,
  })),
}));
jest.mock('../src/media/sort/path', () => ({
  getSortOptionsFromParams: async () => ({
    sortBy: 'takenAt',
    sortWithPriority: false,
  }),
}));

const serverProps = {
  params: Promise.resolve({ sortType: 'taken-at', sortOrder: 'descending' }),
  searchParams: Promise.resolve({}),
};
const variants = [
  ['home', HomePage, getGridMediaPageCached],
  ['full', FullPage, getMediaPageCached],
  ['sorted full', SortedFullPage, getMediaPageCached],
  ['grid', GridPage, getGridMediaPageCached],
  ['sorted grid', SortedGridPage, getGridMediaPageCached],
] as const;

beforeEach(() => {
  jest.mocked(getMedia).mockResolvedValue([]);
  jest.mocked(getMediaCached).mockResolvedValue([]);
  jest.mocked(getMediaPageCached).mockResolvedValue({ photos: [], hasMore: false });
  jest.mocked(getGridMediaPageCached).mockResolvedValue({ photos: [], hasMore: false });
  jest.mocked(getMediaMetaCached).mockResolvedValue({
    count: 0, dateRange: undefined,
  });
});

it.each(variants)('surfaces a %s feed read failure', async (
  _name, page, readMedia,
) => {
  const failure = new Error('Feed unavailable');
  jest.mocked(readMedia).mockRejectedValueOnce(failure);

  await expect(page(serverProps)).rejects.toBe(failure);
});

it.each(variants)('shows the %s empty state for an empty result', async (
  _name, page,
) => {
  expect((await page(serverProps)).type).toBe(MediaEmptyState);
});

it.each([
  [HomePage, getGridMediaPageCached],
  [GridPage, getGridMediaPageCached],
  [FullPage, getMediaPageCached],
] as const)('renders the account’s chosen order directly on a bare feed', async (route, read) => {
  jest.mocked(getEffectiveMediaSortOptions).mockResolvedValueOnce({
    sortBy: 'createdAtAsc', sortWithPriority: false,
  });
  jest.mocked(read).mockResolvedValueOnce({ photos: [{ id: 'first' } as Media], hasMore: true });
  const view = await route(serverProps);
  expect(view.props).toMatchObject({ sortBy: 'createdAtAsc' });
  expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ sortBy: 'createdAtAsc' }));
});

it.each([HomePage, GridPage, SortedGridPage])('returns the first grid cards while categories are still loading', async route => {
  const readCategories = jest.mocked(getDataForCategoriesCached);
  let finishCategories!: (result: Awaited<ReturnType<typeof readCategories>>) => void;
  readCategories.mockReturnValueOnce(new Promise(resolve => { finishCategories = resolve; }));
  const photos = [{ id: 'first-visible-card' } as Media];
  jest.mocked(getGridMediaPageCached).mockResolvedValueOnce({ photos, hasMore: false });
  const result = route(serverProps);
  try {
    const ready = await Promise.race([result, new Promise<undefined>(resolve => setTimeout(resolve, 0))]);
    expect(ready?.props).toMatchObject({ photos, initialHasMore: false, categoryData: expect.any(Promise) });
  } finally {
    finishCategories({} as Awaited<ReturnType<typeof readCategories>>);
    await result;
  }
});

it('keeps the grid available when category aggregates fail', async () => {
  jest.mocked(getDataForCategoriesCached).mockRejectedValueOnce(new Error('Sidebar unavailable'));
  const photos = [{ id: 'visible-card' } as Media];
  jest.mocked(getGridMediaPageCached).mockResolvedValueOnce({ photos, hasMore: false });

  const { props } = await GridPage(serverProps);
  expect(props.photos).toBe(photos);
  await expect(props.categoryData).resolves.toBe(NULL_CATEGORY_DATA);
});

it.each([HomePage, GridPage, SortedGridPage])('lets the first grid query finish before requesting the sidebar', async route => {
  const readCategories = jest.mocked(getDataForCategoriesCached);
  const readCount = jest.mocked(getMediaMetaCached);
  readCategories.mockClear();
  readCount.mockClear();
  let finish!: (value: Awaited<ReturnType<typeof getGridMediaPageCached>>) => void;
  jest.mocked(getGridMediaPageCached).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const response = route(serverProps);
  try {
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(readCategories).not.toHaveBeenCalled();
    expect(readCount).not.toHaveBeenCalled();
  } finally {
    finish({ photos: [{ id: 'visible-card' } as Media], hasMore: true });
    await response;
  }
  expect(readCategories).toHaveBeenCalledTimes(1);
  expect(readCount).toHaveBeenCalledTimes(1);
});

it.each([HomePage, GridPage, SortedGridPage])('skips sidebar reads for empty grids', async route => {
  const readCategories = jest.mocked(getDataForCategoriesCached);
  const readCount = jest.mocked(getMediaMetaCached);
  readCategories.mockClear();
  readCount.mockClear();

  expect((await route(serverProps)).type).toBe(MediaEmptyState);
  expect(readCategories).not.toHaveBeenCalled();
  expect(readCount).not.toHaveBeenCalled();
});

it('uses the full-feed lookahead instead of waiting for an exact count', async () => {
  jest.mocked(getMediaMetaCached).mockClear();
  jest.mocked(getMediaPageCached).mockResolvedValueOnce({
    photos: [{ id: 'one' } as Media],
    hasMore: true,
  });

  const result = await FullPage(serverProps);

  expect(getMediaMetaCached).not.toHaveBeenCalled();
  expect(result.props).toMatchObject({
    photosCount: 2,
    initialHasMore: true,
  });
});

it.each([GridPage, SortedGridPage])(
  'uses grid lookahead for pagination instead of counting the feed',
  async page => {
    jest.mocked(getGridMediaPageCached).mockResolvedValueOnce({
      photos: [{ id: 'one' } as Media],
      hasMore: true,
    });
    jest.mocked(getMediaMetaCached).mockClear();

    const result = await page(serverProps);

    expect(getMediaMetaCached).toHaveBeenCalledTimes(1);
    expect(getMediaMetaCached).toHaveBeenCalledWith();
    expect(result.props).toMatchObject({
      photosCount: 2,
      initialHasMore: true,
    });
  },
);

it.each([HomePage, GridPage, SortedGridPage])(
  'can render grid cards while the sidebar total is still pending',
  async page => {
    let resolveCount!: (count: { count: number; dateRange: undefined }) => void;
    jest.mocked(getMediaMetaCached).mockReturnValueOnce(new Promise(resolve => {
      resolveCount = resolve;
    }));
    jest.mocked(getGridMediaPageCached).mockResolvedValueOnce({
      photos: [{ id: 'one' } as Media],
      hasMore: true,
    });

    const result = await page(serverProps);
    expect(result.props.photos).toEqual([{ id: 'one' }]);
    resolveCount({ count: 42, dateRange: undefined });
    await expect(result.props.photosCountWithExcludes).resolves.toBe(42);
  },
);

it('still generates home metadata when the feed is unavailable', async () => {
  const failure = new Error('Feed unavailable');
  jest.mocked(getGridMediaPageCached).mockRejectedValueOnce(failure);

  await expect(generateHomeMetadata()).resolves.toEqual({});
});

it('surfaces a recents read failure', async () => {
  const failure = new Error('Recents unavailable');
  jest.mocked(getMediaCached).mockRejectedValueOnce(failure);

  await expect(RecentsPage()).rejects.toBe(failure);
});

it('redirects to the gallery when recents is genuinely empty', async () => {
  await expect(RecentsPage()).rejects.toMatchObject({
    digest: 'NEXT_REDIRECT;replace;/;307;',
  });
});

it('still generates recents metadata when the count is unavailable', async () => {
  jest.mocked(getMediaMetaCached).mockRejectedValueOnce(new Error('Unavailable'));

  await expect(generateRecentsMetadata()).resolves.toEqual({});
});

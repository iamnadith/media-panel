import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import MediaPage, { generateMetadata } from '../app/[photoId]/page';
import SearchPage from '../app/search/page';
import { pathForMedia } from '@/app/path';
import { USER_DEFAULT_SORT_OPTIONS } from '@/app/config';
import { formattedDateRangeForMedia, type Media } from '@/media';
import { getMediaNearIdCached } from '@/media/cache';
import { getMedia, getMediaMeta } from '@/media/query';
import type { SortBy } from '@/media/sort';
import MediaDetailPage from '@/media/MediaDetailPage';

jest.mock('next/navigation', () => ({
  usePathname: () => '/search',
  useRouter: () => ({}),
}));
jest.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
jest.mock('../src/tag', () => ({ TAG_PRIVATE: 'private' }));
jest.mock('../src/media', () => ({
  INFINITE_SCROLL_GRID_INITIAL: 2,
  INFINITE_SCROLL_GRID_MULTIPLE: 2,
  RELATED_GRID_MEDIA_TO_SHOW: 3,
  descriptionForMedia: () => 'Media description',
  downloadFileNameForMedia: () => '',
  formattedDateRangeForMedia: jest.fn(() => ({})),
  getDisplayTranscodeStatus: () => undefined,
  getMediaPreviewUrl: () => undefined,
  getAdjacentMedia: (current: Media, photos: Media[]) => ({
    previous: photos[photos.indexOf(current) - 1],
    next: photos[photos.indexOf(current) + 1],
  }),
  titleForMedia: (photo: Media) => photo.id,
}));
jest.mock('../src/media/query', () => ({
  getMedia: jest.fn(),
  getMediaMeta: jest.fn(),
}));
jest.mock('../src/media/cache', () => ({
  getMediaDetailPrimary: (photoId: string) => jest.requireMock('../src/media/query').getMedia(photoId),
  getMediaNearIdCached: jest.fn(),
}));
jest.mock('../src/media/sort/preference', () => ({
  getEffectiveMediaSortOptions: async () => ({
    sortBy: 'createdAtAsc', sortWithPriority: true,
  }),
}));

jest.mock('../src/app/AppState', () => ({
  useAppState: () => ({}),
  useAppMediaState: () => ({}),
}));
jest.mock('../src/auth/usePersonalFavorite', () => () => ({}));
jest.mock('../src/i18n/state/client', () => ({
  useAppText: () => ({
    nav: { prevShort: 'Previous', nextShort: 'Next' },
    photo: { photo: 'Photo' },
  }),
}));
jest.mock('../src/media/actions', () => ({}));
jest.mock('../src/media/useMediaScrollRestoration', () => () => false);
jest.mock('../src/components/useNavigateOrRunActionWithToast', () =>
  () => () => undefined);
jest.mock('../src/components/AppGrid', () =>
  ({ contentMain }: { contentMain: ReactNode }) => contentMain);
jest.mock('../src/components/AnimateItems', () =>
  function AnimateItems({ items }: { items: ReactNode[] }) {
    return <>{items}</>;
  });
jest.mock('../src/components/DivDebugBaselineGrid', () =>
  ({ children }: { children: ReactNode }) => children);
jest.mock('../src/components/Tooltip', () =>
  ({ children }: { children: ReactNode }) => children);
jest.mock('../src/components/LinkWithLoaderBackground', () =>
  function LinkWithLoaderBackground({ children, href }: {
    children: ReactNode
    href: string
  }) {
    return <a href={href}>{children}</a>;
  });
jest.mock('../src/share/ShareButton', () => () => null);
jest.mock('../src/tag/TagHeader', () => () => null);
jest.mock('../src/tag/PrivateHeader', () => () => null);
jest.mock('../src/camera/CameraHeader', () => () => null);
jest.mock('../src/film/FilmHeader', () => () => null);
jest.mock('../src/focal/FocalLengthHeader', () => () => null);
jest.mock('../src/recipe/RecipeHeader', () => () => null);
jest.mock('../src/lens/LensHeader', () => () => null);
jest.mock('../src/year/YearHeader', () => () => null);
jest.mock('../src/recents/RecentsHeader', () => () => null);
jest.mock('../src/album/AlbumHeader', () => () => null);
jest.mock('../src/media/MediaLarge', () =>
  function MediaLarge({ photo, swipePreviousPath, swipeNextPath, deferredSwipePaths }: {
    photo: Media
    swipePreviousPath?: string
    swipeNextPath?: string
    deferredSwipePaths?: Promise<{ swipePreviousPath?: string, swipeNextPath?: string }>
  }) {
    const { useEffect, useState } = jest.requireActual<typeof import('react')>('react');
    const [paths, setPaths] = useState<Awaited<typeof deferredSwipePaths>>();
    useEffect(() => {
      void deferredSwipePaths?.then(setPaths);
    }, [deferredSwipePaths]);
    const previous = paths?.swipePreviousPath ?? swipePreviousPath;
    const next = paths?.swipeNextPath ?? swipeNextPath;
    return <div data-testid="detail-hero" data-photo-id={photo.id}>
      {previous && <a href={previous}>Swipe previous</a>}
      {next && <a href={next}>Swipe next</a>}
    </div>;
  });
jest.mock('../src/media/InfiniteMediaScroll', () =>
  ({ initialGridPhotos = [], children }: {
    initialGridPhotos?: Media[]
    children: (page: { key: string, photos: Media[] }) => ReactNode
  }) => children({
    key: 'more', photos: [...initialGridPhotos, { id: 'additional' } as Media],
  }));
jest.mock('../src/media/MediaGrid', () =>
  function MediaGrid({ photos, sortBy, shuffleSeed, query }: {
    photos: Media[]
    sortBy?: SortBy
    shuffleSeed?: string
    query?: string
  }) {
    return <>{photos.map(photo => <a
      key={photo.id} href={pathForMedia({ photo, sortBy, shuffleSeed, query })}
    >
      {photo.id}
    </a>)}</>;
  });

const query = 'R&D #1 + rain';
const sortBy = 'createdAtAsc';
const media = (id: string) => ({ id }) as Media;
const previous = media('previous');
const selected = media('selected');
const next = media('next');
const loadPrimary = jest.mocked<
  (photoId: string) => Promise<Media | undefined>
>(getMedia);

it('renders the collection hero and related cards while the collection count is pending', async () => {
  let finishMetadata!: (value: { count: number }) => void;
  const collectionMetadata = new Promise<{ count: number }>(resolve => { finishMetadata = resolve; });
  await act(async () => {
    render(<MediaDetailPage photo={selected} photos={[selected, next]} photosGrid={[next]}
      collectionMetadata={collectionMetadata}
      headerOverride={({ count }) => <span>{count} in collection</span>} />);
  });
  const hero = screen.getByTestId('detail-hero');
  const related = screen.getByRole('link', { name: 'next' });
  expect(screen.queryByText('80 in collection')).toBeNull();
  await act(async () => { finishMetadata({ count: 80 }); });
  expect(screen.getByText('80 in collection')).toBeTruthy();
  expect(screen.getByTestId('detail-hero')).toBe(hero);
  expect(screen.getByRole('link', { name: 'next' })).toBe(related);
});

it('adds the original collection position and related cards without remounting the hero', async () => {
  type Navigation = { photos: Media[], photosGrid: Media[], indexNumber: number };
  let finishNavigation!: (value: Navigation) => void;
  const detailNavigation = new Promise<Navigation>(resolve => { finishNavigation = resolve; });
  await act(async () => {
    render(<MediaDetailPage photo={selected} photos={[selected]} category="music"
      collectionMetadata={Promise.resolve({ count: 80 })}
      detailNavigation={detailNavigation}
      headerOverride={({ count }, { indexNumber }) => <span>{indexNumber} of {count}</span>} />);
  });
  const hero = screen.getByTestId('detail-hero');
  expect(screen.queryByText('7 of 80')).toBeNull();
  await act(async () => {
    finishNavigation({ photos: [previous, selected, next], photosGrid: [next], indexNumber: 7 });
  });
  expect(screen.getByText('7 of 80')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'next' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Swipe next' }).getAttribute('href')).toBe('/category/music/next');
  expect(screen.getByTestId('detail-hero')).toBe(hero);
});

const expectSearchLink = (label: string, id: string) => {
  const href = screen.getByRole('link', { name: label }).getAttribute('href');
  const url = new URL(href ?? '', 'https://media.example');
  expect(url.pathname).toBe(`/${id}`);
  expect(url.searchParams.get('query')).toBe(query);
  expect(url.searchParams.get('sort')).toBe(sortBy);
};

it.each([1, 2])('links to query-aware details for a %s-result feed', async count => {
  jest.mocked(getMedia).mockResolvedValueOnce([selected]);
  jest.mocked(getMediaMeta).mockResolvedValueOnce({ count, dateRange: undefined });

  render(await SearchPage({
    searchParams: Promise.resolve({ query: [` ${query} `, 'ignored'] }),
  }));

  expectSearchLink('selected', selected.id);
  if (count > 1) { expectSearchLink('additional', 'additional'); }
});

it('renders the detail before neighbours and adds navigation without replacing it', async () => {
  const photos = [previous, selected, next];
  const load = jest.mocked(getMediaNearIdCached);
  load.mockClear();
  let resolveNeighbours!: (value: Awaited<ReturnType<typeof load>>) => void;
  load.mockReturnValueOnce(new Promise(resolve => {
    resolveNeighbours = resolve;
  }));
  let resolvePrimary!: (value: Media) => void;
  loadPrimary.mockResolvedValueOnce(selected).mockReturnValueOnce(new Promise(resolve => {
    resolvePrimary = resolve;
  }));

  const props = {
    params: Promise.resolve({ photoId: selected.id }),
    searchParams: Promise.resolve({ sort: sortBy, query: ` ${query} ` }),
  };
  const metadata = await generateMetadata(props);
  expect(load).not.toHaveBeenCalled();
  expect(metadata.openGraph?.url).toMatch(/\/selected$/);

  const pendingDetail = MediaPage(props);
  await act(async () => {});
  expect(load).toHaveBeenCalled();
  resolvePrimary(selected);
  const detail = await pendingDetail;
  await act(async () => { render(detail); });
  const hero = screen.getByTestId('detail-hero');
  const title = screen.getByRole('heading', { level: 1 });
  expect(hero.dataset.photoId).toBe(selected.id);
  expect(screen.queryByRole('link', { name: 'Next' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Swipe next' })).toBeNull();

  await act(async () => {
    resolveNeighbours({
      photo: selected, photos, photosGrid: photos, indexNumber: 2,
    });
  });

  for (const [photoId, options] of load.mock.calls) {
    expect(photoId).toBe(selected.id);
    expect(options).toMatchObject({
      excludeFromFeeds: true,
      sortBy,
      sortWithPriority: USER_DEFAULT_SORT_OPTIONS.sortWithPriority,
      query,
    });
  }
  expect(load).toHaveBeenCalled();
  expect(screen.getByTestId('detail-hero')).toBe(hero);
  expect(screen.getByRole('heading', { level: 1 })).toBe(title);
  expectSearchLink('Previous', previous.id);
  expectSearchLink('Next', next.id);
  expectSearchLink('Swipe previous', previous.id);
  expectSearchLink('Swipe next', next.id);
  expectSearchLink('next', next.id);
  expect(formattedDateRangeForMedia).toHaveBeenLastCalledWith([selected], undefined);
});

it('keeps normal detail navigation for a blank search query', async () => {
  const photos = [selected, next];
  const load = jest.mocked(getMediaNearIdCached);
  load.mockResolvedValueOnce({
    photo: selected, photos, photosGrid: photos, indexNumber: 1,
  });
  loadPrimary.mockResolvedValueOnce(selected);

  const detail = await MediaPage({
    params: Promise.resolve({ photoId: selected.id }),
    searchParams: Promise.resolve({ query: '  ' }),
  });
  await act(async () => { render(detail); });
  const nextLink = await screen.findByRole('link', { name: 'Next' });

  expect(load).toHaveBeenLastCalledWith(selected.id, expect.objectContaining({
    sortBy,
    query: undefined,
  }), expect.any(Function), 'cards');
  expect(nextLink.getAttribute('href')).toBe(`/next?sort=${sortBy}`);
});

it('preserves the shuffle seed in related cards, arrows and swipe navigation', async () => {
  const shuffleSeed = '1234567890abcdef'.repeat(2);
  const load = jest.mocked(getMediaNearIdCached);
  load.mockResolvedValueOnce({
    photo: selected, photos: [selected, next], photosGrid: [next], indexNumber: 1,
  });
  loadPrimary.mockResolvedValueOnce(selected);
  const detail = await MediaPage({
    params: Promise.resolve({ photoId: selected.id }),
    searchParams: Promise.resolve({ sort: 'shuffle', shuffle: shuffleSeed, query }),
  });
  await act(async () => { render(detail); });

  expect(load).toHaveBeenLastCalledWith(selected.id, expect.objectContaining({
    sortBy: 'shuffle', shuffleSeed, query,
  }), expect.any(Function), 'cards');
  for (const label of ['Next', 'Swipe next', 'next']) {
    const link = await screen.findByRole('link', { name: label });
    const href = new URL(link.getAttribute('href')!, 'https://media.example');
    expect(href.pathname).toBe('/next');
    expect(href.searchParams.get('shuffle')).toBe(shuffleSeed);
  }
});

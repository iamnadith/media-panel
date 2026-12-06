import { act, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import MediaGridPage from '@/media/MediaGridPage';
import MediaGridPageClient from '@/media/MediaGridPageClient';
import type { Media } from '@/media';
import type { MediaSetCategories } from '@/category';
import { SHUFFLE_RELOAD_PENDING } from '@/media/sort/reload';

const mockGridRender = jest.fn();

jest.mock('../src/app/path', () => ({ PATH_GRID_INFERRED: '/grid' }));
jest.mock('../src/app/config', () => ({ SHOW_CATEGORIES_ON_MOBILE: true }));
jest.mock('../src/media', () => ({ GRID_METADATA_FIRST_PAGE_SIZE: 288 }));
jest.mock('../src/components/MaskedScroll', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
jest.mock('../src/components/AnimateItems', () => ({
  __esModule: true,
  default: ({ items }: { items: ReactNode[] }) => <div>{items}</div>,
}));
jest.mock('../src/category/mobile', () => ({
  hasEnoughTopEntities: ({ tags }: MediaSetCategories) => tags.length > 0,
}));
jest.mock('../src/media/MediaGridContainer', () => ({
  __esModule: true,
  default: ({ photos, sidebar }: { photos: Media[], sidebar: ReactNode }) => {
    mockGridRender();
    return <><main>{photos.map(photo => photo.id)}</main>{sidebar}</>;
  },
}));
jest.mock('../src/media/MediaGridSidebar', () => ({
  __esModule: true,
  default: ({ tags, aboutTextSafelyParsedHtml, containerHeight }: MediaSetCategories & {
    aboutTextSafelyParsedHtml: string
    containerHeight: number
  }) => <aside data-height={containerHeight}>{tags[0]?.tag}: {aboutTextSafelyParsedHtml}</aside>,
}));
jest.mock('../src/media/TopMediaEntities', () => ({
  __esModule: true,
  default: ({ tags }: MediaSetCategories) => <nav>{tags[0]?.tag}</nav>,
}));

it.each([
  { sortBy: 'takenAt', hasMore: true, preloads: true },
  { sortBy: 'takenAt', hasMore: false, preloads: false },
  { sortBy: 'shuffle', hasMore: true, preloads: false },
] as const)('controls the grid preload for $sortBy with more cards: $hasMore', async ({
  sortBy, hasMore, preloads,
}) => {
  await act(async () => {
    render(<MediaGridPage
      photos={[{ id: 'first-card' } as Media]}
      photosCount={hasMore ? 2 : 1}
      photosCountWithExcludes={1}
      initialHasMore={hasMore}
      sortBy={sortBy}
      sortWithPriority={false}
      categoryData={Promise.resolve({ tags: [] } as unknown as MediaSetCategories)}
    />);
  });
  const hint = document.querySelector<HTMLLinkElement>('link[rel="preload"][as="fetch"]');
  if (preloads) {
    expect(hint?.getAttribute('crossorigin')).toBe('anonymous');
    expect(hint?.getAttribute('fetchpriority')).toBe('low');
    const url = new URL(hint!.href);
    expect(url.pathname).toBe('/api/media/grid-page');
    expect(JSON.parse(url.searchParams.get('page')!)).toEqual({
      offset: 0, excludeFromFeeds: true, excludeIds: ['first-card'], hidden: 'exclude',
      limit: 288, sortBy, sortWithPriority: false,
    });
  } else {
    expect(hint).toBeNull();
  }
});

it.each([true, false])('preloads the current shuffle cursor only when the reload is settled: %s', async pending => {
  const seed = '0123456789abcdef'.repeat(2);
  const root = document.documentElement;
  root.toggleAttribute(SHUFFLE_RELOAD_PENDING, pending);
  const prior = Object.getOwnPropertyDescriptor(document, 'currentScript');
  const selector = 'link[rel="preload"]';
  try {
    const view = await act(async () => render(<MediaGridPage
      photos={[{ id: 'first-card' } as Media]}
      photosCount={2}
      photosCountWithExcludes={1}
      initialHasMore
      initialShuffleAfterId="first-card"
      shuffleSeed={seed}
      sortBy="shuffle"
      sortWithPriority={false}
      categoryData={Promise.resolve({ tags: [] } as unknown as MediaSetCategories)}
    />));
    const script = view.container.querySelector<HTMLScriptElement>('script[data-grid-next-page]');
    expect(script).not.toBeNull();
    Object.defineProperty(document, 'currentScript', { configurable: true, value: script });
    new Function(script!.text)();
    const hint = document.head.querySelector<HTMLLinkElement>(selector);
    if (pending) { expect(hint).toBeNull(); }
    else {
      expect(hint?.as).toBe('fetch');
      expect(hint?.crossOrigin).toBe('anonymous');
      const url = new URL(hint!.href);
      expect(JSON.parse(url.searchParams.get('page')!)).toEqual({
        offset: 0, excludeFromFeeds: true, hidden: 'exclude', limit: 288,
        sortBy: 'shuffle', sortWithPriority: false, shuffleAfterId: 'first-card', shuffleSeed: seed,
      });
    }
  } finally {
    document.head.querySelector(selector)?.remove();
    root.removeAttribute(SHUFFLE_RELOAD_PENDING);
    if (prior) { Object.defineProperty(document, 'currentScript', prior); }
    else { Reflect.deleteProperty(document, 'currentScript'); }
  }
});

it.each([true, false])('keeps the first grid cards mounted while category data streams (mobile links: %s)', async hasTags => {
  let resolveCategories!: (data: MediaSetCategories) => void;
  const categoryData = new Promise<MediaSetCategories>(resolve => { resolveCategories = resolve; });
  type AboutText = { aboutTextSafelyParsedHtml: string };
  let resolveAbout!: (about: AboutText) => void;
  const aboutText = new Promise<AboutText>(resolve => { resolveAbout = resolve; });
  await act(async () => {
    render(<MediaGridPageClient
      photos={[{ id: 'first-card' } as Media]}
      photosCount={1}
      photosCountWithExcludes={1}
      sortBy="takenAt"
      sortWithPriority={false}
      categoryData={categoryData}
      aboutText={aboutText}
    />);
  });

  const grid = screen.getByText('first-card');
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(screen.queryByRole('complementary')).toBeNull();

  await act(async () => {
    resolveCategories({ tags: hasTags ? [{ tag: 'landscape' }] : [] } as MediaSetCategories);
  });

  expect(screen.getByText('first-card')).toBe(grid);
  expect(screen.queryByRole('complementary')).toBeNull();
  expect(Boolean(screen.queryByRole('navigation'))).toBe(hasTags);

  await act(async () => {
    resolveAbout({ aboutTextSafelyParsedHtml: 'About this grid' });
  });

  expect(screen.getByText('first-card')).toBe(grid);
  expect((await screen.findByRole('complementary')).textContent).toContain('About this grid');
  expect(Boolean(screen.queryByRole('navigation'))).toBe(hasTags);
});

it('updates the sidebar for viewport height changes without rerendering the media feed', async () => {
  const previous = Object.getOwnPropertyDescriptor(window, 'visualViewport');
  const viewport = Object.assign(new EventTarget(), { height: 800 });
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
  try {
    let resolveCategories!: (data: MediaSetCategories) => void;
    const categoryData = new Promise<MediaSetCategories>(resolve => { resolveCategories = resolve; });
    const view = await act(async () => render(<MediaGridPageClient
      photos={[{ id: 'first-card' } as Media]}
      photosCount={1}
      photosCountWithExcludes={1}
      sortBy="takenAt"
      sortWithPriority={false}
      categoryData={categoryData}
    />));
    await act(async () => { resolveCategories({ tags: [] } as unknown as MediaSetCategories); });
    await waitFor(() => expect(screen.getByRole('complementary').dataset.height).toBe('800'));
    mockGridRender.mockClear();

    viewport.height = 720;
    viewport.dispatchEvent(new Event('resize'));
    await waitFor(() => expect(screen.getByRole('complementary').dataset.height).toBe('720'));
    expect(mockGridRender).not.toHaveBeenCalled();
    view.unmount();
  } finally {
    if (previous) { Object.defineProperty(window, 'visualViewport', previous); }
    else { Reflect.deleteProperty(window, 'visualViewport'); }
  }
});

it('releases desktop sidebar work on mobile while keeping the Grid and mobile categories mounted', async () => {
  const previousMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  const previousViewport = Object.getOwnPropertyDescriptor(window, 'visualViewport');
  const breakpoint = Object.assign(new EventTarget(), { matches: false });
  const viewport = Object.assign(new EventTarget(), { height: 800 });
  const addViewportListener = jest.spyOn(viewport, 'addEventListener');
  const removeViewportListener = jest.spyOn(viewport, 'removeEventListener');
  const matchMedia = jest.fn(() => breakpoint);
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: matchMedia });
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
  const categoryData = Promise.resolve({ tags: [{ tag: 'landscape' }] } as MediaSetCategories);
  const view = await act(async () => render(<MediaGridPageClient
    photos={[{ id: 'first-card' } as Media]}
    photosCount={1}
    photosCountWithExcludes={1}
    sortBy="takenAt"
    sortWithPriority={false}
    categoryData={categoryData}
  />));
  try {
    const grid = screen.getByText('first-card');
    const mobileCategories = await screen.findByRole('navigation');
    expect(matchMedia).toHaveBeenCalledWith('(min-width: 48rem)');
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(addViewportListener).not.toHaveBeenCalled();
    mockGridRender.mockClear();

    await act(async () => {
      breakpoint.matches = true;
      breakpoint.dispatchEvent(new Event('change'));
    });
    await waitFor(() => expect(screen.getByRole('complementary').dataset.height).toBe('800'));
    const resizeListener = addViewportListener.mock.calls.find(([event]) => event === 'resize')?.[1];
    expect(resizeListener).toBeDefined();

    act(() => {
      breakpoint.matches = false;
      breakpoint.dispatchEvent(new Event('change'));
    });
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(removeViewportListener).toHaveBeenCalledWith('resize', resizeListener);
    expect(screen.getByText('first-card')).toBe(grid);
    expect(screen.getByRole('navigation')).toBe(mobileCategories);
    expect(mockGridRender).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    if (previousMatchMedia) { Object.defineProperty(window, 'matchMedia', previousMatchMedia); }
    else { Reflect.deleteProperty(window, 'matchMedia'); }
    if (previousViewport) { Object.defineProperty(window, 'visualViewport', previousViewport); }
    else { Reflect.deleteProperty(window, 'visualViewport'); }
  }
});

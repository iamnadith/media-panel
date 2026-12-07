import { act, fireEvent, render } from '@testing-library/react';
import MediaGrid from '@/media/MediaGrid';
import MediaDetailRelated from '@/media/MediaDetailRelated';
import {
  announceDetailNavigationStart, announceMediaNavigationStart, DETAIL_NAVIGATION_GRACE_MS,
} from '@/media/detail-navigation-status';
import type { Media } from '@/media';
import type { SortBy } from '@/media/sort';
import { suspendDetailPreviews } from '@/media/detail-video-playback';
import { getGridCardTile } from '@/media/grid-layout-groups';
import { MEDIA_FEED_SCROLL_RESTORED_EVENT, rememberMediaScrollPosition } from '@/media/useMediaScrollRestoration';

jest.mock('../src/app/config', () => ({ GRID_ASPECT_RATIO: 1 }));
const mockCreateGridBatch = jest.fn();
jest.mock('react/jsx-runtime', () => {
  const runtime = jest.requireActual('react/jsx-runtime');
  return {
    ...runtime,
    jsx: (type: { type?: { name?: string } }, ...args: unknown[]) => {
      if (type.type?.name === 'GridTileBatch') { mockCreateGridBatch(); }
      return runtime.jsx(type, ...args);
    },
  };
});
const mockAppState = jest.fn(() => ({
  videoPreviewMode: 'smart', isWideGrid: false, isCommandKOpen: false,
  isGridHighDensity: false,
}));
jest.mock('../src/app/AppState', () => ({ useAppMediaState: () => mockAppState() }));
jest.mock('../src/components', () => ({ GRID_GAP_CLASSNAME: '' }));
jest.mock('../src/components/AppGrid', () =>
  ({ contentMain }: { contentMain: React.ReactNode }) => contentMain);
jest.mock('../src/components/SelectTileOverlay', () => () => null);
const mockSelectMedia = jest.fn(() => ({}));
jest.mock('../src/admin/select/SelectMediaState', () => ({ useSelectMediaState: () => mockSelectMedia() }));
jest.mock('../src/admin/select/SelectMediaProvider', () => ({ DATA_KEY_MEDIA_GRID: 'data-grid' }));
jest.mock('../src/media/PersonalFavoriteButton', () => ({
  GridFavoriteIndicator: () => <span data-testid="favorite-indicator" />,
}));
const mockFavoriteIds = jest.fn<{ data?: string[], isUserSignedIn?: boolean }, []>(() => ({}));
jest.mock('../src/auth/usePersonalFavorite', () => ({ usePersonalFavoriteIds: () => mockFavoriteIds() }));
jest.mock('../src/media', () => ({ altTextForMedia: (photo: Media) => photo.id }));
jest.mock('../src/app/path', () => ({
  getMediaPathParts: () => ({ prefix: '', suffix: '', privateSuffix: '' }),
  formatMediaPath: (photo: Media) => `/${photo.id}`,
}));
const mockPathSort = jest.fn<SortBy | undefined, [string]>(() => undefined);
jest.mock('../src/media/sort/path', () => ({ getFeedSortByFromPath: (path: string) => mockPathSort(path) }));
const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  usePathname: () => '/grid',
  useRouter: () => ({ push: mockPush }),
}));
jest.mock('../src/media/useMediaScrollRestoration', () => ({
  MEDIA_FEED_SCROLL_RESTORED_EVENT: 'media-feed-scroll-restored',
  rememberMediaScrollPosition: jest.fn(),
}));
jest.mock('../src/media/MediaMedium', () => ({
  __esModule: true,
  default: ({
    photo, autoPreviewEnabled, previewStartupPriority, preloadVideoPreview,
    deferOffscreenMedia, observeMediaPreload, prioritizePoster, imageSizes, prefetch, onNavigateStart,
    initiallyLoadPreviewImage, pacePosterRequests, nativeLazyPosters, pauseBackgroundPosters, sortBy,
  }: {
    photo: Media
    autoPreviewEnabled: boolean
    previewStartupPriority: boolean
    preloadVideoPreview: boolean
    deferOffscreenMedia: boolean
    observeMediaPreload: boolean
    prioritizePoster: boolean
    imageSizes?: string
    prefetch?: boolean | null
    onNavigateStart?: () => void
    initiallyLoadPreviewImage?: boolean
    pacePosterRequests?: boolean
    nativeLazyPosters?: boolean
    pauseBackgroundPosters?: boolean
    sortBy?: SortBy
  }) => <a
    href={`/${photo.id}`}
    onClick={onNavigateStart && (event => { event.preventDefault(); onNavigateStart(); })}
    data-media-id={photo.id}
    data-testid={photo.id}
    data-playing={autoPreviewEnabled}
    data-focused={previewStartupPriority}
    data-preload={preloadVideoPreview}
    data-defer-media={deferOffscreenMedia}
    data-observe-media={observeMediaPreload}
    data-prioritize-poster={prioritizePoster}
    data-image-sizes={imageSizes}
    data-prefetch={prefetch === null ? 'auto' : prefetch}
    data-eager-poster={initiallyLoadPreviewImage}
    data-paced-poster={pacePosterRequests}
    data-native-lazy-poster={nativeLazyPosters}
    data-paused-poster={pauseBackgroundPosters}
    data-sort={sortBy}
  />,
}));
const media = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id }) as Media);
const nextFrame = () => act(() => { jest.advanceTimersByTime(20); });

it('resolves sort once for the grid and passes explicit sort through to every card', () => {
  mockPathSort.mockClear().mockReturnValue('shuffle');
  const view = render(<MediaGrid photos={media} />);
  try {
    expect(mockPathSort).toHaveBeenCalledTimes(1);
    expect(media.map(photo => view.getByTestId(photo.id).dataset.sort)).toEqual(Array(5).fill('shuffle'));
    view.rerender(<MediaGrid photos={media} sortBy="createdAt" />);
    expect(mockPathSort).toHaveBeenCalledTimes(1);
    expect(media.map(photo => view.getByTestId(photo.id).dataset.sort)).toEqual(Array(5).fill('createdAt'));
  } finally {
    view.unmount();
    mockPathSort.mockClear().mockReturnValue(undefined);
  }
});

it('renders four eager related posters and leaves the others to native lazy loading', () => {
  const view = render(<MediaDetailRelated photos={media} mainPlaybackMediaId="main" />);
  expect(media.map(photo => view.getByTestId(photo.id).dataset.eagerPoster))
    .toEqual(['true', 'true', 'true', 'true', 'false']);
  const laterPoster = view.getByTestId('e');
  expect(laterPoster.dataset.pacedPoster).toBe('false');
  expect(laterPoster.dataset.nativeLazyPoster).toBe('true');
  expect(laterPoster.dataset.prioritizePoster).toBe('false');
});

it('releases the outgoing related previews immediately and keeps the poster links mounted', () => {
  jest.useFakeTimers();
  const related = (id: string) => <MediaDetailRelated photos={media} mainPlaybackMediaId={id} />;
  const view = render(related('first'));
  try {
    const posterLink = view.getByTestId('a');
    expect(posterLink.dataset.playing).toBe('true');
    expect(posterLink.dataset.pausedPoster).toBe('false');
    act(() => announceDetailNavigationStart('next'));
    expect(posterLink.dataset.playing).toBe('false');
    expect(posterLink.dataset.preload).toBe('false');
    expect(posterLink.dataset.pausedPoster).toBe('true');
    expect(view.getByTestId('a')).toBe(posterLink);
    expect(posterLink.getAttribute('href')).toBe('/a');

    view.rerender(related('second'));
    expect(view.getByTestId('a').dataset.playing).toBe('true');
    expect(view.getByTestId('a').dataset.pausedPoster).toBe('false');
    fireEvent.click(view.getByTestId('a'));
    expect(view.getByTestId('a').dataset.playing).toBe('false');
    act(() => jest.advanceTimersByTime(4_000));
    expect(view.getByTestId('a').dataset.playing).toBe('true');
    expect(view.getByTestId('a').dataset.pausedPoster).toBe('false');
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it('pauses only the current grid and resumes it if navigation stalls', () => {
  jest.useFakeTimers();
  const grid = (scope: string) => <MediaGrid photos={media} navigationScope={scope} />;
  const view = render(grid('first'));
  try {
    const link = view.getByTestId('a');
    expect(link.dataset.pausedPoster).toBe('false');
    act(() => announceMediaNavigationStart());
    expect(link.dataset.pausedPoster).toBe('true');
    expect(view.getByTestId('a')).toBe(link);

    view.rerender(grid('second'));
    expect(link.dataset.pausedPoster).toBe('false');
    view.rerender(grid('first'));
    expect(link.dataset.pausedPoster).toBe('false');
    fireEvent.click(link);
    expect(link.dataset.pausedPoster).toBe('true');
    act(() => { jest.advanceTimersByTime(DETAIL_NAVIGATION_GRACE_MS); });
    expect(link.dataset.pausedPoster).toBe('false');
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it('pauses late-arriving related previews while their main video is buffering', () => {
  let stopMain = suspendDetailPreviews('main-video');
  const stopOther = suspendDetailPreviews('another-video');
  const view = render(<MediaGrid
    photos={media}
    autoplaySmartPreviews
    mainPlaybackMediaId="main-video"
  />);
  try {
    expect(view.getByTestId('a').dataset.playing).toBe('false');
    expect(view.getByTestId('a').dataset.preload).toBe('false');
    act(() => { stopMain(); });
    stopMain = () => {};
    expect(view.getByTestId('a').dataset.playing).toBe('true');
    expect(view.getByTestId('a').dataset.preload).toBe('true');
  } finally {
    view.unmount();
    stopMain();
    stopOther();
  }
});

it('reuses the grid after unrelated app updates and reflects grid preference changes', () => {
  const view = render(<MediaGrid photos={media} />);
  const firstTile = view.getByTestId('a').parentElement!;
  const renderCount = mockSelectMedia.mock.calls.length;

  mockAppState.mockReturnValueOnce({
    videoPreviewMode: 'smart', isWideGrid: false, isCommandKOpen: true, isGridHighDensity: false,
  });
  view.rerender(<MediaGrid photos={media} />);
  expect(mockSelectMedia).toHaveBeenCalledTimes(renderCount);

  mockAppState.mockReturnValueOnce({
    videoPreviewMode: 'smart', isWideGrid: true, isCommandKOpen: true, isGridHighDensity: false,
  });
  view.rerender(<MediaGrid photos={media} />);
  expect(mockSelectMedia).toHaveBeenCalledTimes(renderCount + 1);
  expect(firstTile.style.aspectRatio).toBe(String(16 / 9));
  expect(view.getByTestId('a').dataset.imageSizes).toContain('(min-width: 40rem) 33.34vw, 50vw');
});

it('keeps detail cards square and at the same density across grid preferences', () => {
  const related = () => <MediaDetailRelated photos={media} mainPlaybackMediaId="main" />;
  const view = render(related());
  const card = view.getByTestId('a');
  const sizes = card.dataset.imageSizes;
  expect(card.parentElement?.style.aspectRatio).toBe('1');
  expect(Array.from(card.closest('[data-media-grid-layout-group]')!.classList)).toEqual(expect.arrayContaining([
    '[--media-grid-columns:2]', 'xs:[--media-grid-columns:4]', 'lg:[--media-grid-columns:6]',
  ]));
  expect(sizes).toContain('(min-width: 24.5rem) 25vw, 50vw');

  for (const isWideGrid of [true, false]) {
    mockAppState.mockReturnValueOnce({
      videoPreviewMode: 'smart', isWideGrid, isGridHighDensity: true, isCommandKOpen: false,
    });
    view.rerender(related());
    expect(view.getByTestId('a')).toBe(card);
    expect(card.parentElement?.style.aspectRatio).toBe('1');
    expect(card.dataset.imageSizes).toBe(sizes);
  }
});

it.each([
  [false, '(min-width: 40rem) 25vw, 50vw'],
  [true, '(min-width: 24.5rem) 25vw, 50vw'],
])('provides responsive image hints for the grid with high density %s', (isGridHighDensity, sizes) => {
  mockAppState.mockReturnValueOnce({
    videoPreviewMode: 'smart', isWideGrid: false, isCommandKOpen: false, isGridHighDensity,
  });
  const view = render(<MediaGrid photos={media} />);
  expect(view.getByTestId('a').dataset.imageSizes).toContain(sizes);
});

it('updates favorite badges as account data changes', () => {
  const view = render(<MediaGrid photos={media} />);
  expect(view.queryByTestId('favorite-indicator')).toBeNull();

  const data = ['a'];
  mockFavoriteIds.mockReturnValueOnce({ data, isUserSignedIn: true });
  view.rerender(<MediaGrid photos={media} />);
  expect(view.getByTestId('a').parentElement?.contains(view.getByTestId('favorite-indicator'))).toBe(true);

  mockFavoriteIds.mockReturnValueOnce({ data, isUserSignedIn: false });
  view.rerender(<MediaGrid photos={media} />);
  expect(view.queryByTestId('favorite-indicator')).toBeNull();
});

it('limits a deep grid favorite update to the affected group', () => {
  const photos = Array.from({ length: 2400 }, (_, index) => ({ id: String(index) }) as Media);
  const view = render(<MediaGrid photos={photos} />);
  const anchor = (id: string) => view.container.querySelector(`a[data-media-id="${id}"]`);
  const unrelatedLink = anchor('2399');
  expect(mockCreateGridBatch.mock.calls.length).toBeGreaterThanOrEqual(100);
  mockCreateGridBatch.mockClear();

  mockFavoriteIds.mockReturnValueOnce({ data: ['1201'], isUserSignedIn: true });
  view.rerender(<MediaGrid photos={photos} />);

  expect(mockCreateGridBatch).toHaveBeenCalledTimes(5);
  expect(anchor('1201')?.parentElement?.contains(view.getByTestId('favorite-indicator')))
    .toBe(true);
  expect(anchor('2399')).toBe(unrelatedLink);
});

it('boosts only the first four posters when the browsing grid opts in', () => {
  const view = render(<MediaGrid photos={media} />);
  const priorities = () => media.map(({ id }) => view.getByTestId(id).dataset.prioritizePoster);
  expect(priorities()).toEqual(['false', 'false', 'false', 'false', 'false']);
  view.rerender(<MediaGrid photos={media} prioritizeInitialPosters />);
  expect(priorities()).toEqual(['true', 'true', 'true', 'true', 'false']);
});

it('uses automatic route prefetch for the first six grid cards and leaves related cards out', () => {
  const photos = Array.from({ length: 8 }, (_, i) => ({ id: String(i) }) as Media);
  const view = render(<MediaGrid photos={photos} />);
  const prefetchModes = () => photos.map(({ id }) => view.getByTestId(id).dataset.prefetch);
  expect(prefetchModes()).toEqual([...Array(6).fill('auto'), 'false', 'false']);
  view.rerender(<MediaGrid photos={photos} prefetchInitialMediaLinks={false} />);
  expect(prefetchModes()).toEqual(Array(8).fill('false'));
});

it('keeps the lightbox overflow link in the same grid as its media tiles', () => {
  const view = render(<MediaGrid photos={media} small additionalTile={<a href="#all">+8</a>} />);
  const firstTile = view.getByTestId('a').parentElement!.parentElement!;
  const overflowTile = view.getByRole('link', { name: '+8' }).parentElement!;
  expect(overflowTile.parentElement).toBe(firstTile.parentElement);
});

it('appends batches without rebuilding unchanged active and dormant grid groups', () => {
  const photos = Array.from({ length: 2400 }, (_, i) => ({ id: String(i) }) as Media);
  const view = render(<MediaGrid photos={photos} />);
  expect(mockCreateGridBatch.mock.calls.length).toBeGreaterThanOrEqual(100);
  mockCreateGridBatch.mockClear();

  view.rerender(<MediaGrid photos={[...photos, { id: 'new' } as Media]} />);
  expect(view.container.querySelector('a[data-media-id="new"]')).not.toBeNull();
  expect(mockCreateGridBatch).toHaveBeenCalledTimes(1);

  const replacement = [...photos];
  replacement[1200] = { id: 'replaced' } as Media;
  view.rerender(<MediaGrid photos={replacement} />);
  expect(view.container.querySelector('a[data-media-id="1200"]')).toBeNull();
  expect(view.container.querySelector('a[data-media-id="replaced"]')).not.toBeNull();
});

it('updates active previews without rebuilding offscreen links in a deep grid', () => {
  const photos = Array.from({ length: 2400 }, (_, i) => ({ id: String(i) }) as Media);
  const view = render(<MediaGrid photos={photos} />);
  expect(view.getByTestId('0').dataset.playing).toBe('false');
  const dormantLink = view.container.querySelector('a[data-media-id="2399"]');
  expect(dormantLink?.hasAttribute('data-media-dormant-link')).toBe(true);
  mockCreateGridBatch.mockClear();

  view.rerender(<MediaGrid photos={photos} autoplaySmartPreviews />);
  expect(view.getByTestId('0').dataset.playing).toBe('true');
  expect(mockCreateGridBatch).toHaveBeenCalledTimes(5);
  expect(view.container.querySelector('a[data-media-id="2399"]')).toBe(dormantLink);
});

it('mounts the saved card batch before the first scroll frame on a cached Back navigation', () => {
  const photos = Array.from({ length: 240 }, (_, index) => ({ id: String(index) }) as Media);
  const view = render(<MediaGrid photos={photos} initialViewportCardIndex={180} />);

  expect(view.container.querySelector('[data-media-id="0"]')
    ?.hasAttribute('data-media-dormant-link')).toBe(true);
  expect(view.container.querySelector('[data-media-id="180"]')
    ?.getAttribute('data-observe-media')).toBe('true');
  expect(view.container.querySelectorAll('[data-observe-media="true"]')).toHaveLength(24);
  expect(view.container.querySelector('[data-media-id="239"]')
    ?.hasAttribute('data-media-dormant-link')).toBe(true);
});

it('restores the deep viewport first and makes all links available before keyboard navigation', () => {
  jest.useFakeTimers();
  const originalCSS = Object.getOwnPropertyDescriptor(window, 'CSS');
  Object.defineProperty(window, 'CSS', {
    configurable: true, value: { ...window.CSS, supports: () => true },
  });
  const photos = Array.from({ length: 2400 }, (_, index) => ({ id: String(index) }) as Media);
  const view = render(<MediaGrid photos={photos} initialViewportCardIndex={1800} />);
  try {
    const links = () => view.container.querySelectorAll('a[data-media-id]');
    expect(links()).toHaveLength(120);
    expect(view.container.querySelector('[data-media-grid-layout-group="0"]')
      ?.childElementCount).toBe(0);
    expect(view.container.querySelector('[data-media-id="1800"]')?.getAttribute('data-observe-media'))
      .toBe('true');
    act(() => { jest.advanceTimersByTime(20); });
    expect(links().length).toBeGreaterThan(120);
    expect(view.container.querySelector('[data-media-id="0"]')).not.toBeNull();
    expect(links().length).toBeLessThan(2400);
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(links()).toHaveLength(2400);
  } finally {
    view.unmount();
    if (originalCSS) { Object.defineProperty(window, 'CSS', originalCSS); }
    else { Reflect.deleteProperty(window, 'CSS'); }
    jest.useRealTimers();
  }
});

it('marks complete groups for reserved height in a windowed grid', () => {
  const photos = Array.from({ length: 245 }, (_, index) => ({ id: String(index) }) as Media);
  const view = render(<MediaGrid photos={photos} />);
  const groups = [...view.container.querySelectorAll('[data-media-grid-layout-group]')];

  expect(groups.map(group => group.hasAttribute('data-media-grid-complete-group')))
    .toEqual([true, true, false]);
  expect(groups[0].parentElement?.classList.contains('media-grid-size-container')).toBe(true);
  expect(groups[1].classList.contains('media-grid-dormant-group')).toBe(true);
});

it('wakes a distant fixed-height group without measuring its skipped tiles', () => {
  jest.useFakeTimers();
  const photos = Array.from({ length: 600 }, (_, index) => ({ id: String(index) }) as Media);
  const view = render(<div data-testid="feed"><MediaGrid photos={photos} /></div>);
  try {
    const feed = view.getByTestId('feed');
    const grid = feed.querySelector<HTMLElement>('[data-media-grid-layout]')!;
    const groups = Array.from(grid.children) as HTMLElement[];
    grid.getBoundingClientRect = () => new DOMRect(0, -18000, 200, 30000);
    const readDormantTile = jest.fn(() => 0);
    groups.forEach((group, index) => {
      group.getBoundingClientRect = () => new DOMRect(0, index * 6000 - 18000, 200, 6000);
      if (index > 0) {
        group.style.contentVisibility = 'auto';
        group.style.rowGap = '0px';
        group.style.setProperty('--media-grid-columns', '2');
        Array.from(group.children).forEach(tile => {
          Object.defineProperty(tile, 'offsetTop', { get: readDormantTile });
        });
      }
    });

    fireEvent(feed, new Event(MEDIA_FEED_SCROLL_RESTORED_EVENT, { bubbles: true }));
    expect(readDormantTile).not.toHaveBeenCalled();
    expect(view.getByTestId('360').dataset.observeMedia).toBe('true');
    expect(view.queryByTestId('599')).toBeNull();
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it('activates the restored Grid viewport before warming nearby rows', () => {
  const originalObserver = globalThis.IntersectionObserver;
  const observer = { observe: jest.fn(), unobserve: jest.fn() } as unknown as IntersectionObserver;
  let notify!: IntersectionObserverCallback;
  globalThis.IntersectionObserver = jest.fn(callback => {
    notify = callback;
    return observer;
  }) as unknown as typeof IntersectionObserver;
  const getRect = HTMLElement.prototype.getBoundingClientRect;
  const measure = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      const id = this.firstElementChild?.getAttribute('data-preview-id');
      return id != null && this.parentElement?.hasAttribute('data-media-grid-layout-group')
        ? new DOMRect(0, (Number(id) - 180) * 100, 600, 100)
        : getRect.call(this);
    });
  jest.useFakeTimers();
  const photos = Array.from({ length: 240 }, (_, index) => ({ id: String(index) }) as Media);
  const view = render(<>
    <div data-testid="other-feed" />
    <div data-testid="restored-feed"><MediaGrid photos={photos} /></div>
  </>);
  try {
    const feed = view.getByTestId('restored-feed');
    const grid = feed.querySelector('[data-media-grid-layout-group]')!.parentElement!;
    grid.getBoundingClientRect = () => new DOMRect(0, -18_000, 600, 24_000);
    photos.forEach(({ id }, index) => {
      const card = feed.querySelector<HTMLElement>(`[data-preview-id="${id}"]`)!;
      const tile = getGridCardTile(card)!;
      Object.defineProperties(tile, {
        offsetTop: { value: index * 100 },
        offsetHeight: { value: 100 },
      });
    });
    const anchor = () => feed.querySelector('[data-media-id="180"]');
    expect(anchor()?.hasAttribute('data-media-dormant-link')).toBe(true);
    fireEvent(view.getByTestId('other-feed'), new Event(MEDIA_FEED_SCROLL_RESTORED_EVENT, { bubbles: true }));
    expect(anchor()?.hasAttribute('data-media-dormant-link')).toBe(true);
    const restoredAt = performance.now();
    fireEvent(feed, new Event(MEDIA_FEED_SCROLL_RESTORED_EVENT, { bubbles: true }));
    expect(anchor()?.hasAttribute('data-media-dormant-link')).toBe(false);
    expect((anchor() as HTMLElement).dataset.observeMedia).toBe('true');
    const tileAt = (id: number) => getGridCardTile(
      feed.querySelector<HTMLElement>(`[data-preview-id="${id}"]`)!,
    )!;
    expect(tileAt(179).hasAttribute('data-media-grid-enter')).toBe(false);
    const firstVisible = tileAt(180);
    expect(firstVisible.hasAttribute('data-media-grid-enter')).toBe(true);
    expect(firstVisible.style.getPropertyValue('--media-grid-enter-delay')).toBe('0s');
    expect(tileAt(181).style.getPropertyValue('--media-grid-enter-delay')).toBe('0.04s');

    const nearby = () => feed.querySelector('[data-media-id="192"]');
    expect(nearby()?.hasAttribute('data-media-dormant-link')).toBe(true);
    fireEvent.resize(window);
    act(() => jest.advanceTimersToNextFrame());
    expect(nearby()?.hasAttribute('data-media-dormant-link')).toBe(true);
    act(() => jest.advanceTimersToNextFrame());
    expect(nearby()?.getAttribute('data-observe-media')).toBe('true');

    const exitAt = (time: number) => {
      act(() => notify([{
        target: firstVisible,
        isIntersecting: false,
        intersectionRatio: 0,
        boundingClientRect: firstVisible.getBoundingClientRect(),
        intersectionRect: new DOMRect(),
        rootBounds: null,
        time,
      }], observer));
    };
    exitAt(restoredAt - 1);
    expect(firstVisible.hasAttribute('data-media-grid-enter')).toBe(true);
    exitAt(performance.now() + 1);
    expect(firstVisible.hasAttribute('data-media-grid-enter')).toBe(false);
  } finally {
    view.unmount();
    jest.useRealTimers();
    measure.mockRestore();
    globalThis.IntersectionObserver = originalObserver;
  }
});

describe('grid Smart preview input', () => {
  const hitTest = jest.fn();
  const originalHitTest = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
  beforeEach(() => {
    jest.useFakeTimers();
    hitTest.mockReset();
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: hitTest });
  });
  afterEach(() => {
    if (originalHitTest) { Object.defineProperty(document, 'elementFromPoint', originalHitTest); }
    else { Reflect.deleteProperty(document, 'elementFromPoint'); }
    jest.useRealTimers();
  });

  const setup = (photos = media, columns = 1) => {
    const view = render(<MediaGrid photos={photos} />);
    nextFrame();
    const cards = photos.map(({ id }, index) => {
      const tile = view.getByTestId(id);
      Object.defineProperty(tile.parentElement!.parentElement, 'offsetTop', {
        value: Math.floor(index / columns) * 100,
      });
      return tile;
    });
    const playing = () => cards.filter(card => card.dataset.playing === 'true')
      .map(card => card.dataset.testid);
    return { cards, playing, view };
  };

  it('subscribes to Smart preview input only when it can use it and keeps the subscription through appends', () => {
    const eventName = 'media-grid-smart-preview-activation';
    const add = jest.spyOn(window, 'addEventListener');
    const remove = jest.spyOn(window, 'removeEventListener');
    mockAppState.mockReturnValueOnce({
      videoPreviewMode: 'off', isWideGrid: false, isCommandKOpen: false, isGridHighDensity: false,
    });
    const { view } = setup();
    try {
      expect(add.mock.calls.filter(([name]) => name === eventName)).toHaveLength(0);
      view.rerender(<MediaGrid photos={media} />);
      view.rerender(<MediaGrid photos={[...media, { id: 'appended' } as Media]} />);
      expect(add.mock.calls.filter(([name]) => name === eventName)).toHaveLength(1);
      view.rerender(<MediaGrid photos={media} autoplaySmartPreviews />);
      expect(remove.mock.calls.filter(([name]) => name === eventName)).toHaveLength(1);
    } finally {
      view.unmount();
      add.mockRestore();
      remove.mockRestore();
    }
  });

  it('activates the hovered row without a scroll or pointer move', () => {
    const { cards, playing } = setup();
    const hover = new MouseEvent('pointerover', { bubbles: true });
    Object.defineProperty(hover, 'pointerType', { value: 'mouse' });
    fireEvent(cards[2], hover);
    nextFrame();
    expect(playing()).toEqual(['c']);
    expect(cards[2].dataset.focused).toBe('true');

    hitTest.mockReturnValue(cards[3]);
    fireEvent.scroll(window);
    nextFrame();
    expect(playing()).toEqual(['d']);
  });

  it('keeps touch scroll presses out of the preview render path when previews are off', () => {
    mockAppState.mockReturnValueOnce({
      videoPreviewMode: 'off', isWideGrid: false, isCommandKOpen: false, isGridHighDensity: false,
    });
    const { cards, playing } = setup();
    const before = mockSelectMedia.mock.calls.length;
    const press = (card: HTMLElement, pointerType: string) => {
      const event = new MouseEvent('pointerdown', { bubbles: true });
      Object.defineProperty(event, 'pointerType', { value: pointerType });
      fireEvent(card, event);
    };

    for (const card of cards) {
      press(card, 'touch');
      fireEvent.pointerCancel(card);
    }
    expect(mockSelectMedia).toHaveBeenCalledTimes(before);
    expect(cards.every(card => card.dataset.focused === 'false')).toBe(true);
    expect(playing()).toEqual([]);

    press(cards[2], 'mouse');
    expect(cards[2].dataset.focused).toBe('true');
  });

  it('updates on a touch swipe and keeps the selected rows during scroll', () => {
    const { cards, playing } = setup();
    hitTest.mockReturnValue(cards[3]);
    fireEvent.scroll(window);
    nextFrame();
    expect(playing()).toEqual([]);

    hitTest.mockReturnValue(cards[1]);
    fireEvent.touchStart(cards[1], { touches: [{ clientX: 10, clientY: 100 }] });
    nextFrame();
    expect(playing()).toEqual(['a', 'b', 'c']);

    fireEvent.pointerCancel(cards[1]);
    hitTest.mockReturnValue(cards[2]);
    fireEvent.touchMove(cards[1], { touches: [{ clientX: 10, clientY: 200 }] });
    nextFrame();
    expect(playing()).toEqual(['b', 'c', 'd']);
    expect(cards[2].dataset.focused).toBe('true');
    expect(cards[2].dataset.preload).toBe('false');

    fireEvent.touchEnd(cards[1]);
    hitTest.mockReturnValue(cards[3]);
    fireEvent.scroll(window);
    nextFrame();
    expect(playing()).toEqual(['b', 'c', 'd']);
    expect(cards[2].dataset.focused).toBe('true');

    fireEvent.touchStart(cards[3], { touches: [{ clientX: 10, clientY: 300 }] });
    nextFrame();
    expect(playing()).toEqual(['c', 'd', 'e']);
  });

  it('skips speculative preview downloads on a touch-first device until a row is selected', () => {
    const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
    let coarse = true;
    const pointer = new EventTarget();
    Object.defineProperty(pointer, 'matches', { get: () => coarse });
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => query === '(pointer: coarse)' ? pointer : undefined,
    });
    const { cards, playing, view } = setup();
    try {
      expect(cards.every(card => card.dataset.preload === 'false')).toBe(true);
      fireEvent.scroll(window);
      nextFrame();
      expect(playing()).toEqual([]);

      hitTest.mockReturnValue(cards[1]);
      fireEvent.touchStart(cards[1], { touches: [{ clientX: 10, clientY: 100 }] });
      nextFrame();
      expect(playing()).toEqual(['a', 'b', 'c']);
      expect(cards.every(card => card.dataset.preload === 'false')).toBe(true);

      coarse = false;
      act(() => { pointer.dispatchEvent(new Event('change')); });
      expect(cards[4].dataset.preload).toBe('true');
    } finally {
      view.unmount();
      coarse = false;
      if (originalMatchMedia) { Object.defineProperty(window, 'matchMedia', originalMatchMedia); }
      else { Reflect.deleteProperty(window, 'matchMedia'); }
    }
  });

  it.each([72, 120])('keeps adjacent touch rows selected across tile boundary %i', boundary => {
    const photos = Array.from({ length: boundary + 8 }, (_, index) => ({ id: String(index) }) as Media);
    const { cards, playing } = setup(photos, 2);
    hitTest.mockReturnValue(cards[boundary - 1]);
    fireEvent.touchStart(cards[boundary - 1], { touches: [{ clientX: 10, clientY: 100 }] });
    nextFrame();
    expect(playing()).toEqual(photos.slice(boundary - 4, boundary + 2).map(photo => photo.id));

    hitTest.mockReturnValue(cards[boundary]);
    fireEvent.touchMove(cards[boundary - 1], { touches: [{ clientX: 10, clientY: 200 }] });
    nextFrame();
    expect(playing()).toEqual(photos.slice(boundary - 2, boundary + 4).map(photo => photo.id));
    expect(cards[boundary - 1].dataset.focused).toBe('false');
    expect(cards[boundary].dataset.focused).toBe('true');
  });

  it('retains selected cards when an updated feed moves them to a different batch', () => {
    const { cards, view } = setup();
    hitTest.mockReturnValue(cards[2]);
    fireEvent.touchStart(cards[2], { touches: [{ clientX: 10, clientY: 200 }] });
    nextFrame();
    expect(cards[2].dataset.focused).toBe('true');

    const inserted = Array.from({ length: 24 }, (_, index) => ({ id: `inserted-${index}` }) as Media);
    view.rerender(<MediaGrid photos={[...inserted, ...media]} />);
    expect(media.filter(({ id }) => view.getByTestId(id).dataset.playing === 'true').map(({ id }) => id))
      .toEqual(['b', 'c', 'd']);
    expect(view.getByTestId('c').dataset.focused).toBe('true');
  });
});

it('animates entering and appended tiles once with a bounded stagger', () => {
  const originalObserver = globalThis.IntersectionObserver;
  let notify: IntersectionObserverCallback;
  const observe = jest.fn();
  const unobserve = jest.fn();
  const observer = { observe, unobserve } as unknown as IntersectionObserver;
  globalThis.IntersectionObserver = jest.fn(callback => {
    notify = callback;
    return observer;
  }) as unknown as typeof IntersectionObserver;
  try {
    const photos = Array.from({ length: 70 }, (_, i) => ({ id: String(i) }) as Media);
    const view = render(<MediaGrid photos={photos.slice(0, 60)} />);
    const lastVisible = view.getByTestId('55').parentElement!.parentElement!;
    const offscreen = view.getByTestId('59').parentElement!.parentElement!;
    const firstVisible = view.getByTestId('13').parentElement!.parentElement!;
    const initialOffscreen = view.getByTestId('11').parentElement!.parentElement!;
    expect(lastVisible.hasAttribute('data-media-grid-enter')).toBe(false);
    expect(initialOffscreen.hasAttribute('data-media-grid-enter')).toBe(true);
    expect(observe).toHaveBeenCalledWith(initialOffscreen);
    const visible = Array.from(observe.mock.calls)
      .map(([target]) => ({
        target,
        isIntersecting: target !== offscreen && target !== initialOffscreen,
        time: performance.now(),
      })) as IntersectionObserverEntry[];
    act(() => notify(visible, observer));
    expect(firstVisible.hasAttribute('data-media-grid-enter')).toBe(true);
    expect(lastVisible.style.getPropertyValue('--media-grid-enter-delay')).toBe('0.44s');
    expect(offscreen.hasAttribute('data-media-grid-enter')).toBe(false);
    expect(initialOffscreen.hasAttribute('data-media-grid-enter')).toBe(false);
    expect(unobserve).not.toHaveBeenCalledWith(initialOffscreen);
    const initialBounds = initialOffscreen.getBoundingClientRect();
    act(() => notify([{
      target: initialOffscreen, isIntersecting: true, time: performance.now(),
      boundingClientRect: initialBounds, intersectionRect: initialBounds,
      rootBounds: null, intersectionRatio: 1,
    }], observer));
    expect(initialOffscreen.hasAttribute('data-media-grid-enter')).toBe(true);
    expect(unobserve).not.toHaveBeenCalledWith(lastVisible);
    act(() => notify([{
      target: lastVisible,
      isIntersecting: false,
      boundingClientRect: lastVisible.getBoundingClientRect(),
      intersectionRatio: 0,
      intersectionRect: new DOMRect(),
      rootBounds: null,
      time: performance.now(),
    }], observer));
    expect(unobserve).toHaveBeenCalledWith(lastVisible);
    expect(lastVisible.hasAttribute('data-media-grid-enter')).toBe(false);
    expect(lastVisible.style.getPropertyValue('--media-grid-enter-delay')).toBe('');
    fireEvent(firstVisible, Object.assign(new Event('animationcancel', { bubbles: true }), {
      animationName: 'media-grid-enter',
    }));
    expect(unobserve).toHaveBeenCalledWith(firstVisible);
    expect(firstVisible.hasAttribute('data-media-grid-enter')).toBe(false);
    act(() => notify(visible, observer));
    expect(lastVisible.hasAttribute('data-media-grid-enter')).toBe(false);
    expect(firstVisible.hasAttribute('data-media-grid-enter')).toBe(false);

    view.rerender(<MediaGrid photos={photos} />);
    expect(view.getByTestId('13').parentElement!.parentElement).toBe(firstVisible);
    expect(view.getByTestId('55').parentElement!.parentElement).toBe(lastVisible);
    const appended = view.getByTestId('69').parentElement!.parentElement!;
    expect(appended.hasAttribute('data-media-grid-enter')).toBe(false);
    const bounds = appended.getBoundingClientRect();
    act(() => notify([{
      target: appended,
      isIntersecting: true,
      boundingClientRect: bounds,
      intersectionRatio: 1,
      intersectionRect: bounds,
      rootBounds: null,
      time: performance.now(),
    }], observer));
    expect(appended.hasAttribute('data-media-grid-enter')).toBe(true);
    view.unmount();
  } finally {
    globalThis.IntersectionObserver = originalObserver;
  }
});

it('observes entrances only in nearby batches and ignores a queued offscreen entry', () => {
  const originalObserver = globalThis.IntersectionObserver;
  const observed = new Set<Element>();
  const observer = {
    observe: (element: Element) => { observed.add(element); },
    unobserve: (element: Element) => { observed.delete(element); },
  } as IntersectionObserver;
  let notify!: IntersectionObserverCallback;
  globalThis.IntersectionObserver = jest.fn(callback => {
    notify = callback;
    return observer;
  }) as unknown as typeof IntersectionObserver;
  jest.useFakeTimers();
  const photos = Array.from({ length: 720 }, (_, index) => ({ id: String(index) }) as Media);
  const view = render(<><div data-testid="sidebar" /><MediaGrid photos={photos} /></>);
  const viewportScroll = jest.replaceProperty(window, 'scrollY', 0);
  const viewportHeight = jest.replaceProperty(window, 'innerHeight', window.innerHeight);
  const viewportWidth = jest.replaceProperty(window, 'innerWidth', window.innerWidth);
  let restoreMeasurements: (() => void) | undefined;
  try {
    let scroll = 0;
    const animatedTile = 528;
    const measureTile = ({ id }: Media) => jest.fn(() => Number(id) * 200);
    const measurements = photos.map(measureTile);
    const cardIndex = (element: HTMLElement) => {
      const id = element.dataset.previewId ?? element.firstElementChild?.getAttribute('data-preview-id');
      return id == null ? -1 : Number(id);
    };
    const renderedTile = (index: number) => getGridCardTile(
      view.container.querySelector<HTMLElement>(`[data-preview-id="${index}"]`)!,
    )!;
    const offsetTop = jest.spyOn(HTMLElement.prototype, 'offsetTop', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return measurements[cardIndex(this)]?.() ?? 0;
      });
    const offsetHeight = jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return cardIndex(this) >= 0 ? 200 : 0;
      });
    const getRect = HTMLElement.prototype.getBoundingClientRect;
    const rect = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const index = cardIndex(this);
        if (index < 0) { return getRect.call(this); }
        // A 0.9 scale moves the top edge inward while the grid row stays put.
        const inset = index === animatedTile ? 10 : 0;
        return new DOMRect(inset, index * 200 - scroll + inset,
          200 - 2 * inset, 200 - 2 * inset);
      });
    restoreMeasurements = () => {
      offsetTop.mockRestore();
      offsetHeight.mockRestore();
      rect.mockRestore();
    };
    const tiles = photos.map((_, index) => renderedTile(index));
    const group = tiles[0].parentElement!;
    const grid = group.parentElement!;
    expect(group.classList.contains('grid-flow-row-dense')).toBe(false);
    let gridWidth = 200;
    let gridHeight = 144000;
    const measureGrid = jest.fn(() => new DOMRect(0, -scroll, gridWidth, gridHeight));
    grid.getBoundingClientRect = measureGrid;
    nextFrame();
    const deepGroup = tiles[500].parentElement!;
    expect(group.classList.contains('media-grid-dormant-group')).toBe(false);
    expect(deepGroup.classList.contains('media-grid-dormant-group')).toBe(true);
    expect(deepGroup.classList.contains('relative')).toBe(true);
    const measuredTiles = measurements.filter(readTop => readTop.mock.calls.length);
    expect(measuredTiles.length).toBeLessThan(20);
    expect(observed.size).toBe(24);
    for (const top of [24, 48, 72, 96, 120]) {
      scroll = top;
      viewportScroll.replaceValue(scroll);
      fireEvent.scroll(window);
      nextFrame();
    }
    fireEvent.scroll(view.getByTestId('sidebar'));
    nextFrame();
    expect(measureGrid).toHaveBeenCalledTimes(1);
    scroll = 200;
    viewportScroll.replaceValue(scroll);
    fireEvent.scroll(window);
    nextFrame();
    expect(measureGrid).toHaveBeenCalledTimes(2);
    fireEvent.scroll(view.container);
    nextFrame();
    expect(measureGrid).toHaveBeenCalledTimes(3);
    expect(observed.has(tiles[500])).toBe(false);
    expect(view.queryByTestId('500')).toBeNull();
    const coldLink = view.container.querySelector<HTMLAnchorElement>('a[data-media-id="500"]')!;
    expect(tiles[500]).toBe(coldLink);
    expect(coldLink.parentElement).toBe(deepGroup);
    expect(coldLink.getAttribute('href')).toContain('/500');
    expect(fireEvent.click(coldLink, { ctrlKey: true })).toBe(true);
    expect(mockPush).not.toHaveBeenCalled();
    fireEvent.click(coldLink);
    expect(rememberMediaScrollPosition).toHaveBeenCalledWith('500', coldLink);
    expect(mockPush).toHaveBeenCalledWith('/500', { scroll: false });
    act(() => { coldLink.focus({ preventScroll: true }); });
    expect(view.getByTestId('0').dataset.deferMedia).toBe('false');
    expect(view.getByTestId('0').dataset.observeMedia).toBe('true');

    scroll = 500 * 200;
    viewportScroll.replaceValue(scroll);
    fireEvent.scroll(window);
    nextFrame();
    expect(observed.size).toBe(48);
    expect(group.classList.contains('media-grid-dormant-group')).toBe(true);
    expect(deepGroup.classList.contains('media-grid-dormant-group')).toBe(false);
    expect(deepGroup.classList.contains('relative')).toBe(true);
    expect(observed.has(tiles[13])).toBe(false);
    const enteringTile = renderedTile(500);
    const adjacentTile = renderedTile(510);
    expect(observed.has(enteringTile)).toBe(true);
    expect(observed.has(adjacentTile)).toBe(true);
    expect(observed.has(renderedTile(528))).toBe(false);
    expect(view.queryByTestId('0')).toBeNull();
    expect(tiles[0].querySelector('a[data-media-id="0"]')).not.toBeNull();
    expect(view.getByTestId('500').dataset.observeMedia).toBe('true');
    expect(document.activeElement).toBe(view.getByTestId('500'));
    expect(measurements[0]).toHaveBeenCalledTimes(1);
    // A scroll jump can queue both visibility changes before the observer
    // callback runs. The card that already left must wait for its next entry.
    const visibilityChanges = [
      [tiles[13], true], [adjacentTile, true], [enteringTile, true], [adjacentTile, false],
    ] as const;
    act(() => notify(visibilityChanges.map(([target, isIntersecting]) => {
      const bounds = target.getBoundingClientRect();
      return {
        target,
        isIntersecting,
        boundingClientRect: bounds,
        intersectionRatio: 1,
        intersectionRect: bounds,
        rootBounds: null,
        time: performance.now(),
      };
    }), observer));
    expect(tiles[13].hasAttribute('data-media-grid-enter')).toBe(false);
    expect(adjacentTile.hasAttribute('data-media-grid-enter')).toBe(false);
    expect(observed.has(adjacentTile)).toBe(true);
    expect(enteringTile.hasAttribute('data-media-grid-enter')).toBe(true);
    expect(enteringTile.style.getPropertyValue('--media-grid-enter-delay')).toBe('0s');
    expect(observed.has(enteringTile)).toBe(true);
    fireEvent(enteringTile, Object.assign(new Event('animationend', { bubbles: true }), {
      animationName: 'media-grid-enter',
    }));
    expect(enteringTile.hasAttribute('data-media-grid-enter')).toBe(false);
    expect(enteringTile.style.getPropertyValue('--media-grid-enter-delay')).toBe('');
    expect(observed.has(enteringTile)).toBe(false);

    scroll = animatedTile * 200 - window.innerHeight - 2600 + 4;
    viewportScroll.replaceValue(scroll);
    fireEvent.scroll(window);
    nextFrame();
    expect(view.getByTestId(String(animatedTile)).dataset.observeMedia).toBe('true');

    scroll = 0;
    viewportScroll.replaceValue(scroll);
    fireEvent.scroll(window);
    nextFrame();
    expect(view.getByTestId('0').dataset.deferMedia).toBe('false');
    expect(view.getByTestId('0').dataset.observeMedia).toBe('true');

    viewportHeight.replaceValue(window.innerHeight - 50);
    fireEvent.resize(window);
    nextFrame();
    expect(measurements[0]).toHaveBeenCalledTimes(1);

    viewportWidth.replaceValue(window.innerWidth + 50);
    fireEvent.resize(window);
    nextFrame();
    expect(measurements[0]).toHaveBeenCalledTimes(2);

    const appended = Array.from({ length: 23 }, (_, index) => ({ id: String(720 + index) }) as Media);
    view.rerender(<><div data-testid="sidebar" /><MediaGrid photos={[...photos, ...appended]} /></>);
    measurements.push(...appended.map(measureTile));
    const rendersAfterAppend = mockSelectMedia.mock.calls.length;
    const measurementsAfterAppend = measureGrid.mock.calls.length;
    gridHeight += appended.length * 200;
    nextFrame();
    expect(measureGrid).toHaveBeenCalledTimes(measurementsAfterAppend + 1);
    expect(measurements[0]).toHaveBeenCalledTimes(2);
    expect(mockSelectMedia).toHaveBeenCalledTimes(rendersAfterAppend);
    expect(view.container.querySelector('a[data-media-id="742"]')).not.toBeNull();

    gridWidth = 240;
    fireEvent.scroll(view.container);
    nextFrame();
    expect(measurements[0]).toHaveBeenCalledTimes(3);

    // Prime the partial tail's bounds, then append across its row boundary.
    scroll = 742 * 200;
    viewportScroll.replaceValue(scroll);
    fireEvent.scroll(window);
    nextFrame();
    const tail = Array.from({ length: 25 }, (_, index) => ({ id: String(743 + index) }) as Media);
    view.rerender(<><div data-testid="sidebar" /><MediaGrid photos={[...photos, ...appended, ...tail]} /></>);
    measurements.push(...tail.map(measureTile));
    gridHeight += tail.length * 200;
    scroll = 743 * 200 + 2600 + 100;
    viewportScroll.replaceValue(scroll);
    fireEvent.scroll(window);
    nextFrame();
    expect(view.getByTestId('743').dataset.observeMedia).toBe('true');

    scroll = 500 * 200;
    viewportScroll.replaceValue(scroll);
    fireEvent.scroll(window);
    nextFrame();
    expect(view.getByTestId('500').dataset.observeMedia).toBe('true');
    const returnedTile = renderedTile(500);
    expect(returnedTile).not.toBe(enteringTile);
    expect(observed.has(returnedTile)).toBe(false);
    expect(returnedTile.hasAttribute('data-media-grid-enter')).toBe(false);

    // Keep both groups active while advancing the last batch of one group.
    scroll = 480 * 200 + 100;
    viewportScroll.replaceValue(scroll);
    fireEvent.scroll(window);
    nextFrame();
    expect(view.queryByTestId('479')).not.toBeNull();
    expect(view.queryByTestId('504')).toBeNull();

    mockCreateGridBatch.mockClear();
    scroll = 504 * 200 - window.innerHeight - 2600 + 200;
    viewportScroll.replaceValue(scroll);
    fireEvent.scroll(window);
    nextFrame();
    expect(view.queryByTestId('479')).not.toBeNull();
    expect(view.queryByTestId('504')).not.toBeNull();
    expect(mockCreateGridBatch).toHaveBeenCalledTimes(5);
  } finally {
    view.unmount();
    restoreMeasurements?.();
    viewportScroll.restore();
    viewportHeight.restore();
    viewportWidth.restore();
    jest.useRealTimers();
    globalThis.IntersectionObserver = originalObserver;
  }
  expect(observed.size).toBe(0);
});

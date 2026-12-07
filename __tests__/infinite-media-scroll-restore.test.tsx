import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Suspense, useRef } from 'react';
import { SWRConfig } from 'swr';
import InfiniteMediaScroll from '@/media/InfiniteMediaScroll';
import { getPublicFeedPageUrl } from '@/media/public-feed-page-url';
import MediaGridContainer from '@/media/MediaGridContainer';
import MediaDetailScrollReset from '@/media/MediaDetailScrollReset';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import useMediaScrollRestoration, {
  captureMediaViewportAnchor,
  guardMediaHistoryScroll,
  hasMediaScrollAnchor,
  MEDIA_FEED_PAGE_COMMITTED_EVENT,
  MEDIA_FEED_SCROLL_RESTORED_EVENT,
  rememberMediaScrollPosition,
} from '@/media/useMediaScrollRestoration';
import type { Media } from '@/media';
import { getMediaPageAction } from '../src/media/actions';
import { markMediaDeletionCompleted } from '@/media/deletion-feed-sync';
import type { MediaPage } from '@/media/query';
import type useVisibility from '@/utility/useVisibility';
import { SHUFFLE_RELOAD_PENDING } from '@/media/sort/reload';
import {
  announceDetailNavigationStart, DETAIL_NAVIGATION_GRACE_MS,
} from '@/media/detail-navigation-status';
import {
  currentHistoryKey,
  ensureLegacyHistoryTracking,
} from '../src/utility/back-navigation';

jest.mock('../src/media', () => ({
  INFINITE_SCROLL_GRID_MULTIPLE: 36,
  parseCachedMediaItemsDates: (photos: Media[]) => photos,
}));
jest.mock('../src/tag', () => ({ TAG_PRIVATE: 'private' }));
jest.mock('../src/media/actions', () => ({
  getMediaPageAction: jest.fn(),
}));
const mockVisibility = jest.fn<void, [Parameters<typeof useVisibility>[0]]>();
jest.mock('../src/utility/useVisibility', () => ({
  __esModule: true,
  default: (options: Parameters<typeof useVisibility>[0]) => mockVisibility(options),
}));
jest.mock('../src/i18n/state/client', () => ({
  useAppText: () => ({ utility: { tryAgain: 'Try again', loadMore: 'Load more' } }),
}));
jest.mock('../src/components/AppGrid', () => ({
  __esModule: true,
  default: ({ contentMain }: { contentMain: React.ReactNode }) => contentMain,
}));
jest.mock('../src/components/Spinner', () => ({ __esModule: true, default: () => null }));
const mockGridRender = jest.fn();
jest.mock('../src/media/MediaGrid', () => ({
  __esModule: true,
  default: ({ animate }: { animate: boolean }) => {
    mockGridRender();
    return <div data-testid="grid" data-animate={animate} />;
  },
}));

const media = (id: string, url = `/${id}`) => ({ id, url }) as Media;
const page = (ids: string[], hasMore = false): MediaPage => ({
  photos: ids.map(id => media(id)),
  hasMore,
});
const scrollStorageKey = () => {
  const key = currentHistoryKey();
  return `media-panel:scroll:${location.pathname}${location.search}${key ? '#' + key : ''}`;
};

const ScrollRestorationProbe = () => {
  useMediaScrollRestoration();
  return null;
};

const KeyedScrollRestorationProbe = () => {
  useMediaScrollRestoration('feed');
  return null;
};

const SearchScrollRestorationProbe = ({ query, anchorTop, anchorId = 'shared' }: {
  query: string
  anchorTop: number
  anchorId?: string
}) => {
  useMediaScrollRestoration(`page-search-${query}`, false, false, query);
  return <a key={anchorId} data-media-id={anchorId} data-layout-top={anchorTop}>
    {query}
  </a>;
};

const feed = (cacheKey = 'restore-deep-grid-card') => <InfiniteMediaScroll
  cacheKey={cacheKey}
  initialOffset={0}
  itemsPerPage={2}
  startImmediately
  useCachedMedia={false}
  restoreCachedPagesOnRemount
>
  {({ key, photos, onLastMediaVisible }) => <div key={key}>
    {photos.map(photo => <span key={photo.id} data-media-id={photo.id}>
      {photo.id}
    </span>)}
    <button onClick={onLastMediaVisible}>Next page</button>
  </div>}
</InfiniteMediaScroll>;

const RevalidationFeed = ({ initialGridPhotos }: { initialGridPhotos?: Media[] }) => <InfiniteMediaScroll
  cacheKey="retry-stale-revalidation"
  initialOffset={0}
  itemsPerPage={2}
  startImmediately
  useCachedMedia={false}
  initialGridPhotos={initialGridPhotos}
>
  {({ key, photos, revalidateMedia }) => <div key={key}>
    {photos.map(photo => <span key={photo.id}>{photo.id}</span>)}
    <button onClick={() => { void revalidateMedia?.('stale-card'); }}>
      Refresh loaded page
    </button>
  </div>}
</InfiniteMediaScroll>;

const RestoredFeed = () => {
  useMediaScrollRestoration();
  return feed('restore-with-anchor');
};

describe('infinite media scroll restoration', () => {
  it('returns a detail entry to the top without restoring an old saved scroll offset', () => {
    jest.useFakeTimers();
    const originalUrl = window.location.href;
    const originalRestoration = Object.getOwnPropertyDescriptor(history, 'scrollRestoration');
    Object.defineProperty(history, 'scrollRestoration', { configurable: true, writable: true, value: 'auto' });
    const scrollY = jest.replaceProperty(window, 'scrollY', 750);
    const scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => {
      scrollY.replaceValue(0);
    });
    const detailUrl = '/album/collection/media-item';
    window.history.replaceState(null, '', detailUrl);
    const key = scrollStorageKey();
    window.sessionStorage.setItem(key, JSON.stringify({ top: 750 }));
    const view = render(<PathnameContext.Provider value={detailUrl}>
      <MediaDetailScrollReset />
    </PathnameContext.Provider>);
    const top = { top: 0, left: 0, behavior: 'instant' };
    try {
      expect(scrollTo).toHaveBeenLastCalledWith(top);
      scrollTo.mockClear();

      window.sessionStorage.removeItem(key);
      guardMediaHistoryScroll();
      expect(history.scrollRestoration).toBe('manual');
      fireEvent(window, new PopStateEvent('popstate'));
      expect(scrollTo).not.toHaveBeenCalled();
      // The browser can restore its saved offset after the handler returned.
      scrollY.replaceValue(750);
      act(() => { jest.advanceTimersByTime(20); });
      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(scrollTo).toHaveBeenLastCalledWith(top);
      expect(history.scrollRestoration).toBe('auto');

      scrollTo.mockClear();
      window.history.replaceState(null, '', '/full');
      guardMediaHistoryScroll();
      fireEvent(window, new PopStateEvent('popstate'));
      expect(scrollTo).not.toHaveBeenCalled();
      expect(history.scrollRestoration).toBe('auto');
    } finally {
      view.unmount();
      window.sessionStorage.removeItem(key);
      window.history.replaceState(null, '', originalUrl);
      if (originalRestoration) { Object.defineProperty(history, 'scrollRestoration', originalRestoration); }
      else { Reflect.deleteProperty(history, 'scrollRestoration'); }
      scrollY.restore();
      scrollTo.mockRestore();
      jest.useRealTimers();
    }
  });

  it.each([
    ['next', 0],
    ['next', 420],
    ['previous', 0],
    ['previous', 420],
  ] as const)(
    'keeps the viewport steady when navigating %s from scroll offset %i',
    (direction, scrollOffset) => {
      const originalUrl = window.location.href;
      const scrollY = jest.replaceProperty(window, 'scrollY', 0);
      const scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => {});
      const currentPath = '/album/collection/current';
      const targetPath = `/album/collection/${direction}`;
      window.history.replaceState(null, '', currentPath);
      const view = render(<PathnameContext.Provider value={currentPath}>
        <MediaDetailScrollReset />
      </PathnameContext.Provider>);
      try {
        scrollTo.mockClear();
        scrollY.replaceValue(scrollOffset);
        act(() => { announceDetailNavigationStart(direction); });
        window.history.replaceState(null, '', targetPath);
        view.rerender(<PathnameContext.Provider value={targetPath}>
          <MediaDetailScrollReset />
        </PathnameContext.Provider>);

        expect(scrollTo).not.toHaveBeenCalled();
        expect(window.scrollY).toBe(scrollOffset);
      } finally {
        view.unmount();
        window.history.replaceState(null, '', originalUrl);
        scrollY.restore();
        scrollTo.mockRestore();
      }
    },
  );

  it('does not carry a cancelled swipe marker into a regular media navigation', () => {
    const originalUrl = window.location.href;
    const scrollY = jest.replaceProperty(window, 'scrollY', 500);
    const scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const currentPath = '/album/collection/current';
    const targetPath = '/album/collection/regular-navigation';
    window.history.replaceState(null, '', currentPath);
    const view = render(<PathnameContext.Provider value={currentPath}>
      <MediaDetailScrollReset />
    </PathnameContext.Provider>);
    try {
      scrollTo.mockClear();
      act(() => {
        announceDetailNavigationStart('next');
        announceDetailNavigationStart();
      });
      window.history.replaceState(null, '', targetPath);
      view.rerender(<PathnameContext.Provider value={targetPath}>
        <MediaDetailScrollReset />
      </PathnameContext.Provider>);

      expect(scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' });
    } finally {
      view.unmount();
      window.history.replaceState(null, '', originalUrl);
      scrollY.restore();
      scrollTo.mockRestore();
    }
  });

  it('bounds cached feeds that never successfully load their first page', async () => {
    const cache = new Map();
    const load = jest.mocked(getMediaPageAction);
    load.mockReset().mockRejectedValue(new Error('Feed unavailable'));
    const renderFeed = (key: string) => <SWRConfig value={{ provider: () => cache }}>
      <div key={key}>{feed(key)}</div>
    </SWRConfig>;
    const view = render(renderFeed('failed-first-page-0'));
    for (let index = 0; index < 10; index++) {
      view.rerender(renderFeed(`failed-first-page-${index}`));
      await screen.findByRole('button', { name: 'Try again' });
    }

    expect(load).toHaveBeenCalledTimes(10);
    await waitFor(() => {
      const keys = [...cache.keys()].filter(key => key.includes('failed-first-page-'));
      expect(keys.some(key => key.includes('failed-first-page-0'))).toBe(false);
      const cachedFeedIds = new Set(keys.map(key => key.match(/failed-first-page-(\d+)/)?.[1]));
      expect(cachedFeedIds.size).toBeLessThanOrEqual(8);
      expect(cachedFeedIds.has('9')).toBe(true);
    });
  });

  it.each(['succeeds', 'fails'] as const)('evicts a feed after its late page request %s', async outcome => {
    const cache = new Map();
    const load = jest.mocked(getMediaPageAction);
    let finishPage!: () => void;
    load.mockReset()
      .mockResolvedValueOnce(page(['old-in-flight-feed'], true))
      .mockReturnValueOnce(new Promise((resolve, reject) => {
        finishPage = () => {
          if (outcome === 'succeeds') { resolve(page(['late-page'])); }
          else { reject(new Error('Late page request failed')); }
        };
      }));
    const renderFeed = (key: string) => <SWRConfig value={{ provider: () => cache }}>
      <div key={key}>{feed(key)}</div>
    </SWRConfig>;
    const oldKey = `evict-feed-with-in-flight-page-${outcome}`;
    const view = render(renderFeed(oldKey));
    await screen.findByText('old-in-flight-feed');
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));

    const newerPrefix = `newer-feed-${outcome}-`;
    for (let index = 0; index < 10; index++) {
      const key = `${newerPrefix}${index}`;
      load.mockResolvedValueOnce(page([key]));
      view.rerender(renderFeed(key));
      await screen.findByText(key);
    }
    await waitFor(() => {
      const keys = [...cache.keys()];
      expect(keys.some(key => key.includes(oldKey))).toBe(true);
      expect(keys.some(key => key.includes(`${newerPrefix}0`))).toBe(false);
      expect(keys.some(key => key.includes(`${newerPrefix}1`))).toBe(false);
      expect(keys.some(key => key.includes(`${newerPrefix}2`))).toBe(true);
    });
    await act(async () => finishPage());

    await waitFor(() => expect([...cache.keys()].filter(key => key.includes(oldKey))).toEqual([]));
    expect(screen.getByText(`${newerPrefix}9`)).toBeTruthy();
  });

  it('captures a dormant grid link by its outer tile position', () => {
    const { getByText } = render(<div data-media-grid-layout="flat">
      <div data-site-header>Header</div>
      <div>
        <a data-media-smart-preview-card data-media-dormant-link data-preview-id="cold"
          data-media-id="cold" href="#cold">Dormant card</a>
      </div>
      <div data-media-smart-preview-card>
        <a data-media-id="active" href="#active">Active card</a>
      </div>
    </div>);
    getByText('Header').getBoundingClientRect = () => new DOMRect(0, 0, 300, 60);
    getByText('Active card').getBoundingClientRect = () => new DOMRect(0, 190, 100, 100);
    const tile = getByText('Dormant card').parentElement!;
    tile.getBoundingClientRect = () => new DOMRect(0, 65, 100, 100);
    Object.defineProperty(tile, 'offsetTop', { value: 65 });

    expect(captureMediaViewportAnchor()).toEqual({ mediaId: 'cold', viewportTop: 65 });
  });

  it('skips offscreen layout groups when saving a viewport anchor', () => {
    const { getByTestId, getByText } = render(<>
      <div data-media-grid-layout="grouped">
        <div data-testid="past-group" data-media-grid-layout-group>
          <div data-media-smart-preview-card><a data-media-id="past">Past card</a></div>
        </div>
        <div data-testid="visible-group" data-media-grid-layout-group>
          <div>
            <a data-media-smart-preview-card data-media-dormant-link data-preview-id="visible"
              data-media-id="visible">Visible card</a>
          </div>
        </div>
      </div>
      <div data-media-grid-layout="flat">
        <div data-media-smart-preview-card><a data-media-id="standalone">Standalone card</a></div>
      </div>
    </>);
    getByTestId('past-group').getBoundingClientRect = () => new DOMRect(0, -900, 200, 800);
    getByTestId('visible-group').getBoundingClientRect = () => new DOMRect(0, 30, 200, 400);
    const pastRect = jest.fn(() => new DOMRect(0, -120, 100, 100));
    getByText('Past card').getBoundingClientRect = pastRect;
    const visibleTile = getByText('Visible card').parentElement!;
    visibleTile.getBoundingClientRect = () => new DOMRect(0, 40, 100, 100);
    Object.defineProperty(visibleTile, 'offsetTop', { value: 40 });
    getByText('Standalone card').getBoundingClientRect = () => new DOMRect(0, 40, 100, 100);

    expect(captureMediaViewportAnchor()).toEqual({ mediaId: 'visible', viewportTop: 40 });
    expect(pastRect).not.toHaveBeenCalled();
  });

  it('loads every remaining batch sequentially without input', async () => {
    jest.useFakeTimers();
    const initialGridPhotos = [media('server-first'), media('server-first')];
    const firstFetched = media('automatic-first');
    const readFirstUrl = jest.fn(() => '/automatic-first');
    Object.defineProperty(firstFetched, 'url', { get: readFirstUrl, enumerable: false });
    const load = jest.mocked(getMediaPageAction);
    load.mockReset()
      .mockResolvedValueOnce({
        photos: [media('server-first', '/changed-url'), firstFetched],
        hasMore: true,
      })
      .mockResolvedValueOnce({
        photos: [media('duplicate-storage', '/CHANGED-url'), media('automatic-next')],
        hasMore: true,
      })
      .mockResolvedValueOnce(page(['automatic-end']));
    const view = render(<SWRConfig value={{ provider: () => new Map() }}>
      <InfiniteMediaScroll
        cacheKey="automatic-grid-through-the-end"
        initialOffset={0}
        itemsPerPage={864}
        initialItemsPerPage={288}
        startImmediately
        autoLoadRemaining
        initialGridPhotos={initialGridPhotos}
        useCachedMedia={false}
      >
        {({ key, photos }) => <div key={key} data-testid="continuous-grid">
          {photos.map(photo => <span key={photo.id}>{photo.id}</span>)}
        </div>}
      </InfiniteMediaScroll>
    </SWRConfig>);
    const onExhausted = jest.fn(() => Boolean(screen.queryByText('automatic-end')));
    window.addEventListener('media-feed-exhausted', onExhausted);
    try {
      expect(await screen.findByText('automatic-end')).toBeTruthy();
      expect(Array.from(screen.getByTestId('continuous-grid').children, item => item.textContent))
        .toEqual(['server-first', 'automatic-first', 'automatic-next', 'automatic-end']);
      expect(load.mock.calls.map(([options]) => [options.offset, options.limit]))
        .toEqual([[0, 288], [288, 864], [1152, 864]]);
      expect(readFirstUrl).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
      await waitFor(() => expect(onExhausted).toHaveReturnedWith(true));
      expect(onExhausted).not.toHaveReturnedWith(false);
    } finally {
      window.removeEventListener('media-feed-exhausted', onExhausted);
      view.unmount();
      load.mockReset();
      jest.useRealTimers();
    }
  });

  it('downloads one metadata page ahead of a delayed grid render and then waits', async () => {
    jest.useFakeTimers();
    const load = jest.mocked(getMediaPageAction);
    load.mockReset()
      .mockResolvedValueOnce(page(['already-visible'], true))
      .mockResolvedValueOnce(page(['render-pending'], true))
      .mockResolvedValueOnce(page(['prefetched-ahead'], true))
      .mockResolvedValueOnce(page(['finished-grid']));
    let resumeRender!: () => void;
    let renderPending = true;
    const renderGate = new Promise<void>(resolve => { resumeRender = resolve; });
    const tick = () => act(async () => { await jest.advanceTimersByTimeAsync(200); });
    const view = render(<SWRConfig value={{ provider: () => new Map() }}>
      <Suspense>
        <InfiniteMediaScroll cacheKey="grid-render-network-overlap" initialOffset={0} itemsPerPage={2}
          initialGridPhotos={[]} startImmediately autoLoadRemaining useCachedMedia={false}>
          {({ photos }) => {
            if (renderPending && photos.some(photo => photo.id === 'render-pending')) { throw renderGate; }
            return <div>{photos.map(photo => <span key={photo.id}>{photo.id}</span>)}</div>;
          }}
        </InfiniteMediaScroll>
      </Suspense>
    </SWRConfig>);
    try {
      await screen.findByText('already-visible');
      await tick();
      await tick();
      expect(load.mock.calls.map(([options]) => options.offset)).toEqual([0, 2, 4]);
      expect(screen.queryByText('prefetched-ahead')).toBeNull();
      await tick();
      expect(load).toHaveBeenCalledTimes(3);

      await act(async () => { renderPending = false; resumeRender(); });
      await tick();
      expect(screen.getByText('finished-grid')).toBeTruthy();
      expect(load.mock.calls.map(([options]) => options.offset)).toEqual([0, 2, 4, 6]);
    } finally {
      view.unmount();
      jest.useRealTimers();
    }
  });

  it('keeps server-rendered cards visible while the first appended grid batch is rendering', async () => {
    const load = jest.mocked(getMediaPageAction);
    load.mockReset();
    let sendPage!: (value: MediaPage) => void;
    load.mockImplementationOnce(() => new Promise(resolve => { sendPage = resolve; }));
    let finishRender!: () => void;
    let rendering = true;
    const renderGate = new Promise<void>(resolve => { finishRender = resolve; });
    const initialGridPhotos = [media('server-card')];

    const view = render(<SWRConfig value={{ provider: () => new Map() }}>
      <Suspense fallback={<p>Grid unavailable</p>}>
        <InfiniteMediaScroll cacheKey="grid-defer-first-append" initialOffset={1} itemsPerPage={2}
          {...{ initialGridPhotos }} startImmediately autoLoadRemaining useCachedMedia={false}>
          {({ key, photos }) => {
            if (rendering && photos.some(photo => photo.id === 'appended-card')) { throw renderGate; }
            return <div key={key}>{photos.map(photo => <span key={photo.id}>{photo.id}</span>)}</div>;
          }}
        </InfiniteMediaScroll>
      </Suspense>
    </SWRConfig>);
    try {
      expect(screen.getByText('server-card')).toBeVisible();
      await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
      await act(async () => sendPage(page(['appended-card'])));
      expect(screen.getByText('server-card')).toBeVisible();
      expect(screen.queryByText('Grid unavailable')).toBeNull();

      await act(async () => { rendering = false; finishRender(); });
      expect(screen.getByText('appended-card')).toBeVisible();
    } finally {
      view.unmount();
      load.mockReset();
    }
  });

  it.each([
    ['a server error', { ok: false, status: 500 }, 'grid'],
    ['a gateway error', { ok: false, status: 503 }, 'grid'],
    ['an invalid JSON response', {
      ok: true, json: async () => { throw new SyntaxError('Unexpected end of JSON input'); },
    }, 'grid'],
    ['an incomplete pagination response', { ok: true, json: async () => ({ photos: [] }) }, 'grid'],
    ['a Full-view gateway error', { ok: false, status: 503 }, 'full'],
  ] as const)('automatically retries the same feed batch after %s', async (_label, response, view) => {
    const originalFetch = globalThis.fetch;
    const succeeded = (body: MediaPage) => ({ ok: true, json: async () => body });
    const fetchGrid = jest.fn()
      .mockResolvedValueOnce(succeeded(page(['grid-before-retry'], true)))
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce(succeeded(page(['grid-after-retry'])));
    globalThis.fetch = fetchGrid;
    try {
      render(<SWRConfig value={{ provider: () => new Map() }}>
        <InfiniteMediaScroll
          cacheKey="grid-gateway-retry"
          initialOffset={0}
          itemsPerPage={2}
          startImmediately
          publicPageView={view}
        >
          {({ photos }) => photos.map(photo => <span key={photo.id}>{photo.id}</span>)}
        </InfiniteMediaScroll>
      </SWRConfig>);
      await screen.findByText('grid-before-retry');
      fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
      await screen.findByText('grid-after-retry');

      expect(screen.getByText('grid-before-retry')).toBeTruthy();
      expect(fetchGrid).toHaveBeenCalledTimes(3);
      expect(fetchGrid.mock.calls[1]).toEqual(fetchGrid.mock.calls[2]);
      expect(fetchGrid.mock.calls[1][1]).toMatchObject({ priority: 'auto' });
      const search = new URLSearchParams(fetchGrid.mock.calls[2][0].split('?')[1]);
      expect(search.get('view')).toBe(view === 'full' ? 'full' : null);
      expect(JSON.parse(search.get('page')!)).toMatchObject({ offset: 2, limit: 2 });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('resumes from the raw shuffle cursor, even when the last row is not displayed', async () => {
    const originalFetch = globalThis.fetch;
    const shuffleSeed = '1234567890abcdef'.repeat(2);
    const fetchGrid = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({
        ...page(['shuffle-first'], true), shuffleAfterId: 'raw-page-boundary',
      }) })
      .mockResolvedValueOnce({ ok: true, json: async () => page(['shuffle-last']) });
    globalThis.fetch = fetchGrid;
    try {
      render(<SWRConfig value={{ provider: () => new Map() }}>
        <InfiniteMediaScroll cacheKey="shuffled" initialOffset={48}
          initialShuffleAfterId="raw-initial-boundary"
          itemsPerPage={2} sortBy="shuffle" shuffleSeed={shuffleSeed}
          startImmediately publicPageView="grid">
          {({ photos }) => photos.map(photo => <span key={photo.id}>{photo.id}</span>)}
        </InfiniteMediaScroll>
      </SWRConfig>);
      await screen.findByText('shuffle-first');
      fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
      await screen.findByText('shuffle-last');

      const requests = fetchGrid.mock.calls.map(([url]) =>
        JSON.parse(new URL(url, 'https://media.example').searchParams.get('page')!));
      expect(requests).toEqual(['raw-initial-boundary', 'raw-page-boundary'].map(shuffleAfterId => expect.objectContaining({
        offset: 0, sortBy: 'shuffle', shuffleSeed, shuffleAfterId,
      })));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('starts pagination only for the new order after a pending shuffle reload', async () => {
    const originalFetch = globalThis.fetch;
    const fetchGrid = jest.fn().mockResolvedValue({ ok: true, json: async () => page(['new-order-card']) });
    globalThis.fetch = fetchGrid;
    const root = document.documentElement;
    root.setAttribute(SHUFFLE_RELOAD_PENDING, '');
    const oldSeed = 'a'.repeat(32);
    const newSeed = 'b'.repeat(32);
    const cache = new Map();
    const feedForSeed = (seed: string) => <SWRConfig value={{ provider: () => cache }}>
      <InfiniteMediaScroll key={seed} cacheKey="shuffle-pending-reload" initialOffset={48}
        initialShuffleAfterId={`boundary-${seed[0]}`} itemsPerPage={2}
        sortBy="shuffle" shuffleSeed={seed} startImmediately publicPageView="grid">
        {({ photos }) => <div>{photos.map(photo => <span key={photo.id}>{photo.id}</span>)}</div>}
      </InfiniteMediaScroll>
    </SWRConfig>;
    const view = render(feedForSeed(oldSeed));
    try {
      await act(async () => {});
      expect(fetchGrid).not.toHaveBeenCalled();
      view.rerender(feedForSeed(newSeed));
      await act(async () => {});
      expect(fetchGrid).not.toHaveBeenCalled();

      await act(async () => { root.removeAttribute(SHUFFLE_RELOAD_PENDING); });
      expect(await screen.findByText('new-order-card')).toBeTruthy();
      expect(fetchGrid).toHaveBeenCalledTimes(1);
      const [url] = fetchGrid.mock.calls[0];
      expect(JSON.parse(new URL(url, 'https://media.example').searchParams.get('page')!))
        .toMatchObject({ shuffleSeed: newSeed, shuffleAfterId: 'boundary-b', offset: 0 });
    } finally {
      view.unmount();
      root.removeAttribute(SHUFFLE_RELOAD_PENDING);
      globalThis.fetch = originalFetch;
    }
  });

  it('loads a deep shuffled feed through a duplicate-only batch and a gateway outage', async () => {
    jest.useFakeTimers();
    const originalFetch = globalThis.fetch;
    const shuffleSeed = '0123456789abcdef'.repeat(2);
    const batchCount = 24;
    const duplicateBatch = 8;
    const failingBatch = 16;
    const batchSize = 864;
    const verifyGrid = jest.fn<void, [Media[], Media[][] | undefined]>();
    let failures = 0;
    const fetchGrid = jest.fn(async (url: string) => {
      const options = JSON.parse(new URL(url, 'https://media.example').searchParams.get('page')!);
      const batch = Number(options.shuffleAfterId.slice('boundary-'.length));
      if (batch === failingBatch && failures++ < 3) { return { ok: false, status: 503 }; }
      const photoBatch = batch === duplicateBatch ? batch - 1 : batch;
      return { ok: true, json: async () => ({
        photos: Array.from({ length: batchSize }, (_, index) => media(`${photoBatch}-${index}`)),
        hasMore: batch < batchCount - 1,
        shuffleAfterId: `boundary-${batch + 1}`,
      }) };
    });
    globalThis.fetch = fetchGrid as unknown as typeof fetch;
    const view = render(<SWRConfig value={{ provider: () => new Map() }}>
      <InfiniteMediaScroll cacheKey="deep-shuffle-through-the-end" initialOffset={48}
        initialGridPhotos={[media('initial-grid-card')]} initialShuffleAfterId="boundary-0"
        itemsPerPage={batchSize} sortBy="shuffle" shuffleSeed={shuffleSeed}
        startImmediately publicPageView="grid" autoLoadRemaining>
        {({ key, photos, photoLayoutGroups }) => {
          verifyGrid(photos, photoLayoutGroups);
          return <output key={key}>{photos.at(-1)?.id}</output>;
        }}
      </InfiniteMediaScroll>
    </SWRConfig>);
    try {
      for (let step = 0; step < 36; step++) {
        await act(async () => { await jest.advanceTimersByTimeAsync(200); });
      }
      expect(screen.getByText(`${batchCount - 1}-${batchSize - 1}`)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
      const ids = verifyGrid.mock.lastCall![0].map(photo => photo.id);
      expect(ids).toEqual(['initial-grid-card', ...Array.from({ length: batchCount }, (_, batch) => (
        batch === duplicateBatch ? [] : Array.from({ length: batchSize }, (_, index) => `${batch}-${index}`)
      )).flat()]);
      const beforeAndAfterDuplicate = verifyGrid.mock.calls.filter(([photos]) =>
        photos.length === 1 + duplicateBatch * batchSize);
      expect(beforeAndAfterDuplicate.length).toBeGreaterThan(1);
      expect(new Set(beforeAndAfterDuplicate.map(([photos]) => photos)).size).toBe(1);
      expect(new Set(beforeAndAfterDuplicate.map(([, groups]) => groups)).size).toBe(1);
      const requests = fetchGrid.mock.calls.map(([url]) =>
        JSON.parse(new URL(url, 'https://media.example').searchParams.get('page')!));
      expect(requests.map(request => request.shuffleAfterId)).toEqual(Array.from({ length: batchCount }, (_, batch) => (
        Array(batch === failingBatch ? 4 : 1).fill(`boundary-${batch}`)
      )).flat());
      expect(requests.every(request => request.shuffleSeed === shuffleSeed && request.offset === 0)).toBe(true);
    } finally {
      view.unmount();
      globalThis.fetch = originalFetch;
      jest.useRealTimers();
    }
  });

  it.each([false, true])('preserves initial Grid cards while scheduling the first append (urgent: %s)', async urgent => {
    jest.useFakeTimers();
    const originalFetch = globalThis.fetch;
    const fetchGrid = jest.fn<Promise<Partial<Response>>, [string, RequestInit]>()
      .mockResolvedValue({ ok: true, json: async () => page(['first-append']) });
    globalThis.fetch = fetchGrid as unknown as typeof fetch;
    const view = render(<SWRConfig value={{ provider: () => new Map() }}>
      <InfiniteMediaScroll cacheKey={`warm-initial-grid-${urgent}`}
        initialOffset={1} itemsPerPage={2} initialGridPhotos={[media('server-card')]}
        startImmediately publicPageView="grid" autoLoadRemaining>
        {({ photos }) => <div>{photos.map(photo => <span key={photo.id}>{photo.id}</span>)}</div>}
      </InfiniteMediaScroll>
    </SWRConfig>);
    try {
      expect(screen.getByText('server-card')).toBeTruthy();
      expect(fetchGrid).not.toHaveBeenCalled();
      if (urgent) {
        await act(async () => { mockVisibility.mock.lastCall![0].onVisible?.(); });
        expect(fetchGrid).toHaveBeenCalledTimes(1);
      }
      await act(async () => { await jest.advanceTimersByTimeAsync(600); });
      expect(screen.getByText('first-append')).toBeTruthy();
      expect(fetchGrid).toHaveBeenCalledTimes(1);
      expect(fetchGrid.mock.calls[0][1]).toMatchObject({ priority: urgent ? 'auto' : 'low' });
    } finally {
      view.unmount();
      globalThis.fetch = originalFetch;
      jest.useRealTimers();
    }
  });

  it.each([true, false])('consumes only the matching grid preload immediately (%s)', async matches => {
    jest.useFakeTimers();
    const originalFetch = globalThis.fetch;
    const fetchGrid = jest.fn().mockResolvedValue({
      ok: true, json: async () => ({ photos: [media('preloaded-card')], hasMore: false }),
    });
    globalThis.fetch = fetchGrid;
    const requestUrl = getPublicFeedPageUrl({
      offset: 0, excludeIds: ['server-card'], limit: 2, hidden: 'exclude',
    });
    const hint = document.createElement('link');
    hint.rel = 'preload';
    hint.setAttribute('as', 'fetch');
    hint.crossOrigin = 'anonymous';
    hint.href = matches ? requestUrl : requestUrl + '&view=full';
    document.head.appendChild(hint);
    const view = render(<SWRConfig value={{ provider: () => new Map() }}>
      <InfiniteMediaScroll cacheKey="hydrate-grid-preload" initialOffset={0}
        itemsPerPage={2} excludeIds={['server-card']} initialGridPhotos={[media('server-card')]}
        startImmediately publicPageView="grid" autoLoadRemaining>
        {({ photos }) => photos.map(photo => <span key={photo.id}>{photo.id}</span>)}
      </InfiniteMediaScroll>
    </SWRConfig>);
    try {
      await act(async () => {});
      expect(fetchGrid).toHaveBeenCalledTimes(matches ? 1 : 0);
      await act(async () => { await jest.advanceTimersByTimeAsync(600); });
      expect(fetchGrid).toHaveBeenCalledTimes(1);
      expect(fetchGrid).toHaveBeenCalledWith(requestUrl,
        expect.objectContaining({ priority: 'low' }));
      expect(screen.getByText('preloaded-card')).toBeInTheDocument();
    } finally {
      view.unmount();
      hint.remove();
      globalThis.fetch = originalFetch;
      jest.useRealTimers();
    }
  });

  it('does not retry a grid response redirected to sign-in', async () => {
    const originalFetch = globalThis.fetch;
    const json = jest.fn();
    const fetchGrid = jest.fn().mockResolvedValue({ ok: true, redirected: true, json });
    globalThis.fetch = fetchGrid;
    try {
      render(<SWRConfig value={{ provider: () => new Map() }}>
        <InfiniteMediaScroll
          cacheKey="grid-sign-in-redirect"
          initialOffset={0}
          itemsPerPage={2}
          startImmediately
          publicPageView="grid"
        >
          {({ photos }) => photos.map(photo => <span key={photo.id}>{photo.id}</span>)}
        </InfiniteMediaScroll>
      </SWRConfig>);
      expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
      expect(fetchGrid).toHaveBeenCalledTimes(1);
      expect(json).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it.each([
    ['grid', 'low'], ['grid', 'auto'], ['full', 'auto'],
  ] as const)('cancels the outgoing %s batch (%s priority) and resumes it on Back', async (feed, priority) => {
    const cache = new Map();
    const originalFetch = globalThis.fetch;
    const succeeded = (body: MediaPage) => ({ ok: true, json: async () => body });
    let batchSignal: AbortSignal | undefined;
    const fetchGrid = jest.fn()
      .mockResolvedValueOnce(succeeded(page(['before-back'], true)))
      .mockImplementationOnce((_, options: RequestInit) => new Promise((_resolve, reject) => {
        batchSignal = options.signal ?? undefined;
        batchSignal?.addEventListener('abort', () => reject(batchSignal?.reason));
      }))
      .mockResolvedValueOnce(succeeded(page(['after-back'])));
    globalThis.fetch = fetchGrid;
    const grid = <InfiniteMediaScroll
      cacheKey={`cancel-abandoned-request-${feed}-${priority}`}
      initialOffset={0}
      itemsPerPage={2}
      startImmediately
      autoLoadRemaining={priority === 'low'}
      publicPageView={feed}
      restoreCachedPagesOnRemount
    >
      {({ key, photos }) => <div key={key}>
        {photos.map(photo => <span key={photo.id}>{photo.id}</span>)}
        <button onClick={() => announceDetailNavigationStart()}>
          Open detail
        </button>
      </div>}
    </InfiniteMediaScroll>;
    const view = render(<SWRConfig value={{ provider: () => cache }}>{grid}</SWRConfig>);
    try {
      await screen.findByText('before-back');
      if (priority === 'auto') {
        fireEvent.click(await screen.findByRole('button', { name: 'Load more', busy: false }));
      }
      await waitFor(() => expect(batchSignal).toBeDefined());
      fireEvent.click(screen.getByRole('button', { name: 'Open detail' }));
      expect(batchSignal?.aborted).toBe(true);
      view.rerender(<SWRConfig value={{ provider: () => cache }}>{null}</SWRConfig>);
      await waitFor(() => expect(batchSignal?.aborted).toBe(true));

      view.rerender(<SWRConfig value={{ provider: () => cache }}>{grid}</SWRConfig>);
      expect(screen.getByText('before-back')).toBeTruthy();
      expect(await screen.findByText('after-back')).toBeTruthy();
      expect(fetchGrid).toHaveBeenCalledTimes(3);
      expect(fetchGrid.mock.calls[2][0]).toBe(fetchGrid.mock.calls[1][0]);
      expect(fetchGrid.mock.calls.slice(1).map(([, options]) => options.priority))
        .toEqual([priority, priority]);
    } finally {
      view.unmount();
      globalThis.fetch = originalFetch;
    }
  });

  it('resumes a paused batch at the same offset when detail navigation never commits', async () => {
    jest.useFakeTimers();
    const originalFetch = globalThis.fetch;
    const fetchGrid = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => page(['current'], true) })
      .mockImplementationOnce((_url, { signal }: RequestInit) => new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      }))
      .mockResolvedValueOnce({ ok: true, json: async () => page(['recovered']) });
    globalThis.fetch = fetchGrid;
    const view = render(<SWRConfig value={{ provider: () => new Map() }}>
      <InfiniteMediaScroll cacheKey="pause-for-stalled-detail" initialOffset={0} itemsPerPage={2}
        startImmediately publicPageView="grid">
        {({ key, photos }) => <div key={key}>
          {photos.map(photo => <span key={photo.id}>{photo.id}</span>)}
          <button onClick={() => announceDetailNavigationStart()}>Open detail</button>
        </div>}
      </InfiniteMediaScroll>
    </SWRConfig>);
    try {
      await screen.findByText('current');
      fireEvent.click(screen.getByRole('button', { name: 'Load more', busy: false }));
      await waitFor(() => expect(fetchGrid).toHaveBeenCalledTimes(2));
      fireEvent.click(screen.getByRole('button', { name: 'Open detail' }));
      expect(fetchGrid.mock.calls[1][1].signal.aborted).toBe(true);
      await act(async () => { await jest.advanceTimersByTimeAsync(DETAIL_NAVIGATION_GRACE_MS - 1); });
      expect(fetchGrid).toHaveBeenCalledTimes(2);
      expect(screen.getByText('current')).toBeTruthy();

      await act(async () => { await jest.advanceTimersByTimeAsync(1); });
      expect(await screen.findByText('recovered')).toBeTruthy();
      expect(fetchGrid).toHaveBeenCalledTimes(3);
      expect(fetchGrid.mock.calls[2][0]).toBe(fetchGrid.mock.calls[1][0]);
    } finally {
      view.unmount();
      globalThis.fetch = originalFetch;
      jest.useRealTimers();
    }
  });

  it('pauses an in-flight automatic batch while hidden and resumes the same page on return', async () => {
    const originalFetch = globalThis.fetch;
    const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const signals: AbortSignal[] = [];
    const pending = (_url: string, { signal }: RequestInit) => new Promise((_resolve, reject) => {
      if (!signal) { throw new Error('Expected a cancellable background request'); }
      signals.push(signal);
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    const fetchGrid = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => page(['before-hide'], true) })
      .mockImplementationOnce(pending)
      .mockImplementationOnce(pending)
      .mockResolvedValueOnce({ ok: true, json: async () => page(['after-show']) });
    globalThis.fetch = fetchGrid;
    const view = render(<SWRConfig value={{ provider: () => new Map() }}>
      <InfiniteMediaScroll cacheKey="pause-hidden-grid" initialOffset={0} itemsPerPage={2}
        startImmediately autoLoadRemaining publicPageView="grid">
        {({ photos }) => photos.map(photo => <span key={photo.id}>{photo.id}</span>)}
      </InfiniteMediaScroll>
    </SWRConfig>);
    try {
      await screen.findByText('before-hide');
      for (let index = 0; index < 2; index++) {
        await waitFor(() => expect(signals).toHaveLength(index + 1));
        hidden.mockReturnValue(true);
        fireEvent(document, new Event('visibilitychange'));
        expect(signals[index].aborted).toBe(true);
        await screen.findByRole('button', { name: 'Try again' });
        fireEvent(window, new Event('online'));
        expect(fetchGrid).toHaveBeenCalledTimes(index + 2);
        expect(screen.getByText('before-hide')).toBeTruthy();

        hidden.mockReturnValue(false);
        if (index === 0) { fireEvent(window, new Event('pageshow')); }
        else { fireEvent(document, new Event('visibilitychange')); }
      }
      expect(await screen.findByText('after-show')).toBeTruthy();
      expect(fetchGrid).toHaveBeenCalledTimes(4);
      expect(fetchGrid.mock.calls.slice(1).map(([url, options]) => [url, options.priority]))
        .toEqual(Array.from({ length: 3 }, () => [fetchGrid.mock.calls[1][0], 'low']));
    } finally {
      view.unmount();
      hidden.mockRestore();
      globalThis.fetch = originalFetch;
    }
  });

  it('promotes the same background batch when the sentinel enters range during retry backoff', async () => {
    jest.useFakeTimers();
    const originalFetch = globalThis.fetch;
    const unavailable = { ok: false, status: 503 };
    const fetchGrid = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => page(['before-backoff'], true) })
      .mockResolvedValueOnce(unavailable)
      .mockResolvedValueOnce(unavailable)
      .mockResolvedValueOnce({ ok: true, json: async () => page(['after-backoff']) });
    globalThis.fetch = fetchGrid;
    const view = render(<SWRConfig value={{ provider: () => new Map() }}>
      <InfiniteMediaScroll
        cacheKey="foreground-grid-during-backoff"
        initialOffset={0}
        itemsPerPage={2}
        autoLoadRemaining
        publicPageView="grid"
        startImmediately
      >
        {({ photos }) => photos.map(photo => <span key={photo.id}>{photo.id}</span>)}
      </InfiniteMediaScroll>
    </SWRConfig>);

    try {
      await act(async () => {});
      expect(screen.getByText('before-backoff')).toBeTruthy();
      await act(async () => { await jest.advanceTimersByTimeAsync(180); });
      expect(fetchGrid.mock.calls.map(([, options]) => options.priority)).toEqual(['auto', 'low', 'low']);

      await act(async () => { mockVisibility.mock.lastCall![0].onVisible?.(); });
      expect(screen.getByText('after-backoff')).toBeTruthy();
      expect(fetchGrid.mock.calls.slice(1).map(([url, options]) => [url, options.priority]))
        .toEqual(['low', 'low', 'auto'].map(priority => [fetchGrid.mock.calls[1][0], priority]));
    } finally {
      view.unmount();
      globalThis.fetch = originalFetch;
      jest.useRealTimers();
    }
  });

  it.each([[2, 503], [3, 500], [1, 408]])('recovers after %i HTTP %i responses', async (failures, status) => {
    const originalFetch = globalThis.fetch;
    const succeeded = (body: MediaPage) => ({ ok: true, json: async () => body });
    const unavailable = { ok: false, status };
    const fetchGrid = jest.fn().mockResolvedValueOnce(succeeded(page(['before-outage'], true)));
    for (let attempt = 0; attempt < failures; attempt++) { fetchGrid.mockResolvedValueOnce(unavailable); }
    fetchGrid
      .mockResolvedValueOnce(succeeded(page(['after-outage'], true)))
      .mockResolvedValueOnce(succeeded(page(['end-of-grid'])));
    globalThis.fetch = fetchGrid;
    try {
      render(<SWRConfig value={{ provider: () => new Map() }}>
        <InfiniteMediaScroll
          cacheKey="grid-background-gateway-recovery"
          initialOffset={0}
          itemsPerPage={2}
          startImmediately
          autoLoadRemaining
          publicPageView="grid"
        >
          {({ photos }) => photos.map(photo => <span key={photo.id}>{photo.id}</span>)}
        </InfiniteMediaScroll>
      </SWRConfig>);
      expect(await screen.findByText('end-of-grid', {}, { timeout: 4_500 })).toBeTruthy();
      expect(screen.getByText('after-outage')).toBeTruthy();
      expect(screen.getByText('before-outage')).toBeTruthy();
      expect(fetchGrid.mock.calls.map(([url]) =>
        JSON.parse(new URLSearchParams(url.split('?')[1]).get('page')!).offset,
      )).toEqual([0, ...Array(failures + 1).fill(2), 4]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it.each([
    [429, '5', 5_000],
    [503, 'Wed, 09 Dec 2026 12:00:05 GMT', 5_000],
    [429, null, 2_000],
  ] as const)('resumes the same batch after HTTP %i and Retry-After %s', async (status, retryAfter, wait) => {
    jest.useFakeTimers({ now: new Date('2026-12-09T12:00:00Z') });
    const originalFetch = globalThis.fetch;
    const success = (body: MediaPage) => ({ ok: true, json: async () => body });
    const fetchGrid = jest.fn()
      .mockResolvedValueOnce(success(page(['before-cooldown'], true)))
      .mockResolvedValueOnce({
        ok: false, status,
        headers: new Headers(retryAfter ? { 'Retry-After': retryAfter } : {}),
      })
      .mockResolvedValueOnce(success(page(['after-cooldown'], true)))
      .mockResolvedValueOnce(success(page(['last-after-cooldown'])));
    globalThis.fetch = fetchGrid;
    const tick = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
    const view = render(<SWRConfig value={{ provider: () => new Map() }}>
      <InfiniteMediaScroll cacheKey={`grid-retry-after-${status}-${retryAfter}`}
        initialOffset={0} itemsPerPage={2} autoLoadRemaining publicPageView="grid" startImmediately>
        {({ photos }) => photos.map(photo => <span key={photo.id}>{photo.id}</span>)}
      </InfiniteMediaScroll>
    </SWRConfig>);
    try {
      await tick(0);
      expect(screen.getByText('before-cooldown')).toBeTruthy();
      await tick(200);
      expect(fetchGrid).toHaveBeenCalledTimes(2);
      await act(async () => { mockVisibility.mock.lastCall![0].onVisible?.(); });
      fireEvent(window, new Event('online'));
      fireEvent.click(screen.getByRole('button'));
      await tick(wait - 201);
      expect(fetchGrid).toHaveBeenCalledTimes(2);

      await tick(400);
      expect(screen.getByText('last-after-cooldown')).toBeTruthy();
      expect(screen.getByText('before-cooldown')).toBeTruthy();
      expect(fetchGrid.mock.calls.map(([url]) =>
        JSON.parse(new URLSearchParams(url.split('?')[1]).get('page')!).offset,
      )).toEqual([0, 2, 2, 4]);
    } finally {
      view.unmount();
      globalThis.fetch = originalFetch;
      jest.useRealTimers();
    }
  });

  it.each([false, true])('recovers a background grid page after a connection loss (offline: %s)', async (offline) => {
    const originalFetch = globalThis.fetch;
    const online = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const succeeded = (body: MediaPage) => ({ ok: true, json: async () => body });
    const fetchGrid = jest.fn()
      .mockResolvedValueOnce(succeeded(page(['grid-before-disconnect'], true)))
      .mockImplementationOnce(async () => {
        online.mockReturnValue(!offline);
        throw new TypeError('Failed to fetch');
      })
      .mockResolvedValueOnce(succeeded(page(['grid-after-disconnect'], true)))
      .mockResolvedValueOnce(succeeded(page(['grid-after-resume'])));
    globalThis.fetch = fetchGrid;
    try {
      render(<SWRConfig value={{ provider: () => new Map() }}>
        <InfiniteMediaScroll
          cacheKey={`grid-background-connection-${offline}`}
          initialOffset={0}
          itemsPerPage={2}
          startImmediately
          autoLoadRemaining
          publicPageView="grid"
        >
          {({ photos }) => photos.map(photo => <span key={photo.id}>{photo.id}</span>)}
        </InfiniteMediaScroll>
      </SWRConfig>);
      await screen.findByText('grid-before-disconnect');
      if (offline) {
        await screen.findByRole('button', { name: 'Try again' });
        expect(fetchGrid).toHaveBeenCalledTimes(2);
        online.mockReturnValue(true);
        fireEvent(window, new Event('online'));
      }
      await screen.findByText('grid-after-resume');
      expect(screen.getByText('grid-after-disconnect')).toBeTruthy();
      expect(fetchGrid.mock.calls.map(([url, options]) => [
        JSON.parse(new URLSearchParams(url.split('?')[1]).get('page')!).offset,
        options.priority,
      ])).toEqual([[0, 'auto'], [2, 'low'], [2, offline ? 'auto' : 'low'], [4, 'low']]);
    } finally {
      online.mockRestore();
      globalThis.fetch = originalFetch;
    }
  });

  it.each([false, true])('resumes the next Grid batch immediately after an offline event (in flight: %s)', async inFlight => {
    jest.useFakeTimers();
    const originalFetch = globalThis.fetch;
    const online = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const success = (value: MediaPage) => ({ ok: true, json: async () => value });
    const fetchGrid = jest.fn().mockResolvedValueOnce(success(page(['before-offline'], true)));
    if (inFlight) {
      fetchGrid.mockImplementationOnce((_url, { signal }: RequestInit) => new Promise((_resolve, reject) => {
        signal!.addEventListener('abort', () => reject(signal!.reason), { once: true });
      }));
    }
    fetchGrid.mockResolvedValueOnce(success(page(['last-after-online'])));
    globalThis.fetch = fetchGrid;
    const tick = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
    const view = render(<SWRConfig value={{ provider: () => new Map() }}>
      <InfiniteMediaScroll cacheKey={`grid-pause-offline-${inFlight}`} initialOffset={0} itemsPerPage={2}
        autoLoadRemaining startImmediately publicPageView="grid">
        {({ photos }) => photos.map(photo => <span key={photo.id}>{photo.id}</span>)}
      </InfiniteMediaScroll>
    </SWRConfig>);
    try {
      await tick(0);
      expect(screen.getByText('before-offline')).toBeTruthy();
      if (inFlight) { await tick(200); }
      online.mockReturnValue(false);
      fireEvent(window, new Event('offline'));
      await tick(1_000);
      expect(fetchGrid).toHaveBeenCalledTimes(inFlight ? 2 : 1);
      if (inFlight) { expect(fetchGrid.mock.calls[1][1].signal.aborted).toBe(true); }

      online.mockReturnValue(true);
      fireEvent(window, new Event('online'));
      await tick(200);
      expect(screen.getByText('last-after-online')).toBeTruthy();
      expect(fetchGrid.mock.calls.map(([url]) =>
        JSON.parse(new URLSearchParams(url.split('?')[1]).get('page')!).offset,
      )).toEqual(inFlight ? [0, 2, 2] : [0, 2]);
    } finally {
      view.unmount();
      online.mockRestore();
      globalThis.fetch = originalFetch;
      jest.useRealTimers();
    }
  });

  it('wakes a failed grid batch once when the user reaches it during recovery backoff', async () => {
    jest.useFakeTimers();
    const originalFetch = globalThis.fetch;
    const fetchGrid = jest.fn()
      .mockResolvedValue({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, json: async () => page(['kept-visible-card'], true) });
    globalThis.fetch = fetchGrid;
    const advanceTime = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
    const view = render(<SWRConfig value={{ provider: () => new Map() }}>
      <InfiniteMediaScroll cacheKey="urgent-grid-recovery" initialOffset={0} itemsPerPage={2}
        startImmediately autoLoadRemaining publicPageView="grid">
        {({ photos }) => photos.map(photo => <span key={photo.id}>{photo.id}</span>)}
      </InfiniteMediaScroll>
    </SWRConfig>);
    try {
      await screen.findByText('kept-visible-card');
      await advanceTime(180);
      await advanceTime(500);
      expect(fetchGrid).toHaveBeenCalledTimes(4);
      expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();

      act(() => { mockVisibility.mock.lastCall![0].onVisible?.(); });
      await advanceTime(1);
      expect(fetchGrid).toHaveBeenCalledTimes(6);
      expect(fetchGrid.mock.calls.slice(-2).map(([, options]) => options.priority)).toEqual(['auto', 'auto']);

      await advanceTime(1_500);
      expect(fetchGrid).toHaveBeenCalledTimes(6);
      fetchGrid.mockResolvedValueOnce({ ok: true, json: async () => page(['last-visible-card']) });
      await advanceTime(500);
      expect(screen.getByText('last-visible-card')).toBeTruthy();
      expect(fetchGrid.mock.calls.slice(1).every(([url]) => url === fetchGrid.mock.calls[1][0])).toBe(true);
    } finally {
      view.unmount();
      globalThis.fetch = originalFetch;
      jest.useRealTimers();
    }
  });

  it('resumes a prolonged outage at a capped rate and pauses retries while hidden', async () => {
    jest.useFakeTimers();
    const originalFetch = globalThis.fetch;
    const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const fetchGrid = jest.fn()
      .mockResolvedValue({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, json: async () => page(['kept-card'], true) });
    globalThis.fetch = fetchGrid;
    const advanceTime = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
    try {
      render(<SWRConfig value={{ provider: () => new Map() }}>
        <InfiniteMediaScroll cacheKey="long-outage" initialOffset={0} itemsPerPage={2}
          startImmediately autoLoadRemaining publicPageView="grid">
          {({ photos }) => photos.map(photo => <span key={photo.id}>{photo.id}</span>)}
        </InfiniteMediaScroll>
      </SWRConfig>);
      await screen.findByText('kept-card');
      await advanceTime(200);
      await advanceTime(500);
      await advanceTime(2_000);
      await advanceTime(8_000);
      expect(fetchGrid).toHaveBeenCalledTimes(8);

      hidden.mockReturnValue(true);
      fireEvent(document, new Event('visibilitychange'));
      fireEvent(window, new Event('online'));
      await advanceTime(60_000);
      expect(fetchGrid).toHaveBeenCalledTimes(8);

      hidden.mockReturnValue(false);
      fireEvent(window, new Event('pageshow'));
      await advanceTime(29_999);
      expect(fetchGrid).toHaveBeenCalledTimes(8);
      fetchGrid.mockResolvedValueOnce({ ok: true, json: async () => page(['last-card']) });
      await advanceTime(1);

      expect(screen.getByText('kept-card')).toBeTruthy();
      expect(screen.getByText('last-card')).toBeTruthy();
      expect(fetchGrid).toHaveBeenCalledTimes(9);
      expect(fetchGrid.mock.calls[8][0]).toBe(fetchGrid.mock.calls[1][0]);
    } finally {
      hidden.mockRestore();
      globalThis.fetch = originalFetch;
      jest.useRealTimers();
    }
  });

  it('retries a failed Full batch once it is needed and stops retrying when the user moves away', async () => {
    jest.useFakeTimers();
    const originalFetch = globalThis.fetch;
    const fetchFull = jest.fn().mockResolvedValue({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, json: async () => page(['current-full-card'], true) });
    globalThis.fetch = fetchFull;
    const advanceTime = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
    const view = render(<SWRConfig value={{ provider: () => new Map() }}>
      <InfiniteMediaScroll cacheKey="full-visible-recovery" initialOffset={0} itemsPerPage={2}
        startImmediately publicPageView="full">
        {({ photos }) => photos.map(photo => <span key={photo.id}>{photo.id}</span>)}
      </InfiniteMediaScroll>
    </SWRConfig>);
    try {
      await screen.findByText('current-full-card');
      fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
      await advanceTime(10_000);
      expect(fetchFull).toHaveBeenCalledTimes(3);

      act(() => mockVisibility.mock.lastCall![0].onVisible?.());
      await advanceTime(1);
      expect(fetchFull).toHaveBeenCalledTimes(5);
      act(() => mockVisibility.mock.lastCall![0].onHidden?.());
      await advanceTime(10_000);
      expect(fetchFull).toHaveBeenCalledTimes(5);

      fetchFull.mockResolvedValueOnce({ ok: true, json: async () => page(['recovered-full-card']) });
      act(() => mockVisibility.mock.lastCall![0].onVisible?.());
      await advanceTime(2_000);
      expect(screen.getByText('recovered-full-card')).toBeTruthy();
      expect(screen.getByText('current-full-card')).toBeTruthy();
      expect(fetchFull.mock.calls.slice(1).every(([url]) => url === fetchFull.mock.calls[1][0])).toBe(true);
    } finally {
      view.unmount();
      globalThis.fetch = originalFetch;
      jest.useRealTimers();
    }
  });

  it('loads the first page from the button before the observer signals', async () => {
    jest.mocked(getMediaPageAction).mockResolvedValueOnce(page(['manual-card']));
    render(<SWRConfig value={{ provider: () => new Map() }}>
      <InfiniteMediaScroll
        cacheKey="manual-page"
        initialOffset={0}
        itemsPerPage={2}
        useCachedMedia={false}
      >
        {({ photos }) => photos.map(photo => (
          <span key={photo.id}>{photo.id}</span>
        ))}
      </InfiniteMediaScroll>
    </SWRConfig>);
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('manual-card')).toBeTruthy();
  });

  it('continues when the sentinel moves into range without a new observer event', async () => {
    const fetchMedia = jest.mocked(getMediaPageAction);
    fetchMedia.mockClear()
      .mockResolvedValueOnce(page(['first'], true))
      .mockResolvedValueOnce(page(['after-scroll']));
    render(<SWRConfig value={{ provider: () => new Map() }}>
      <aside data-testid="unrelated-scroll-area" />
      {feed('sentinel-scroll-between-observer-events')}
    </SWRConfig>);
    await screen.findByText('first');

    const { ref, onVisible } = mockVisibility.mock.lastCall![0];
    const rect = ref.current!.getBoundingClientRect();
    const bounds = jest.spyOn(ref.current!, 'getBoundingClientRect')
      .mockReturnValue({ ...rect, top: 20_000 });
    try {
      act(() => onVisible?.());
      expect(fetchMedia).toHaveBeenCalledTimes(1);
      bounds.mockReturnValue({ ...rect, top: 0 });
      const requestFrame = jest.spyOn(window, 'requestAnimationFrame');
      try {
        fireEvent.scroll(screen.getByTestId('unrelated-scroll-area'));
        expect(requestFrame).not.toHaveBeenCalled();
      } finally {
        requestFrame.mockRestore();
      }
      fireEvent.scroll(window);
      expect(await screen.findByText('after-scroll')).toBeTruthy();
      expect(fetchMedia).toHaveBeenCalledTimes(2);
    } finally {
      bounds.mockRestore();
    }
  });

  it('retries a failed first page', async () => {
    jest.mocked(getMediaPageAction)
      .mockRejectedValueOnce(new Error('First page failed'))
      .mockResolvedValueOnce(page(['recovered-first-card']));

    render(<SWRConfig value={{ provider: () => new Map() }}>
      {feed('retry-first-page')}
    </SWRConfig>);

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('recovered-first-card')).toBeTruthy();
  });

  it('keeps the visible cards when retrying a failed next page', async () => {
    const fetchMedia = jest.mocked(getMediaPageAction);
    let resolveRetry!: (result: MediaPage) => void;
    const retry = new Promise<MediaPage>(resolve => { resolveRetry = resolve; });
    fetchMedia
      .mockClear()
      .mockResolvedValueOnce(page(['loaded-a', 'loaded-b'], true))
      .mockRejectedValueOnce(new Error('Next page failed'))
      .mockReturnValueOnce(retry);

    render(<SWRConfig value={{ provider: () => new Map() }}>
      {feed('retry-next-page')}
    </SWRConfig>);

    await screen.findByText('loaded-a');
    fireEvent.click(screen.getByText('Next page'));
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    await screen.findByRole('button', { name: 'Load more', busy: true });
    expect(screen.getByText('loaded-a')).toBeTruthy();
    resolveRetry(page(['recovered-next-card']));
    expect(await screen.findByText('recovered-next-card')).toBeTruthy();
    expect(fetchMedia.mock.calls.map(([options]) => options.offset))
      .toEqual([0, 2, 2]);
  });

  it('deduplicates identical storage URLs across separate pages', async () => {
    const fetchMedia = jest.mocked(getMediaPageAction);
    fetchMedia.mockClear()
      .mockResolvedValueOnce({
        photos: [media('first-copy', '/same-storage-url.mp4')],
        hasMore: true,
      })
      .mockResolvedValueOnce({
        photos: [media('later-copy', '/SAME-storage-url.mp4')],
        hasMore: false,
      });

    render(<SWRConfig value={{ provider: () => new Map() }}>
      {feed('duplicate-storage-across-pages')}
    </SWRConfig>);

    expect(await screen.findByText('first-copy')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(fetchMedia).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('later-copy')).toBeNull();
  });

  it('retries a failed refresh of a page that still has cached cards', async () => {
    const fetchMedia = jest.mocked(getMediaPageAction);
    fetchMedia
      .mockClear()
      .mockResolvedValueOnce(page(['stale-card'], true))
      .mockRejectedValueOnce(new Error('Refresh failed'))
      .mockResolvedValueOnce(page(['fresh-card'], true));

    render(<SWRConfig value={{ provider: () => new Map() }}>
      <RevalidationFeed />
    </SWRConfig>);

    expect(await screen.findByText('stale-card')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh loaded page' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('fresh-card')).toBeTruthy();
    expect(fetchMedia.mock.calls.map(([options]) => options.offset))
      .toEqual([0, 0, 0]);
  });

  it('refreshes the ordered suffix once when several visible deletions finish together', async () => {
    const load = jest.mocked(getMediaPageAction);
    load.mockReset()
      .mockResolvedValueOnce(page(['ordered-head', 'ordered-first-delete'], true))
      .mockResolvedValueOnce(page(['ordered-last-delete', 'ordered-tail']))
      .mockResolvedValueOnce(page(['ordered-head', 'ordered-tail'], true))
      .mockResolvedValueOnce(page(['ordered-new-tail']));
    render(<SWRConfig value={{ provider: () => new Map() }}>{
      feed('coalesced-ordered-deletions')
    }</SWRConfig>);

    await screen.findByText('ordered-first-delete');
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByText('ordered-last-delete');
    act(() => {
      markMediaDeletionCompleted('ordered-last-delete');
      markMediaDeletionCompleted('ordered-first-delete');
    });
    await screen.findByText('ordered-new-tail');
    expect(screen.getByText('ordered-head')).toBeTruthy();
    expect(screen.getByText('ordered-tail')).toBeTruthy();
    expect(screen.queryByText('ordered-first-delete')).toBeNull();
    expect(screen.queryByText('ordered-last-delete')).toBeNull();
    expect(load.mock.calls.map(([options]) => options.offset)).toEqual([0, 2, 0, 2]);
  });

  it('keeps completed grid layout groups stable while appending to a partial group', async () => {
    const firstCards = Array.from({ length: 121 }, (_, index) => media(`card-${index}`));
    const load = jest.mocked(getMediaPageAction);
    load.mockReset().mockResolvedValueOnce(page(['appended-card']));
    const delivered = jest.fn();
    render(<SWRConfig value={{ provider: () => new Map() }}>
      <InfiniteMediaScroll cacheKey="stable-grid-layout-groups" initialOffset={121}
        itemsPerPage={2} initialGridPhotos={firstCards} useCachedMedia={false}
      >
        {({ key, photos, photoLayoutGroups }) => {
          delivered(photoLayoutGroups);
          return <div key={key}>{photos.at(-1)?.id}</div>;
        }}
      </InfiniteMediaScroll>
    </SWRConfig>);

    const [completeGroup, partialGroup] = delivered.mock.lastCall![0];
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('appended-card')).toBeTruthy();
    const [unchangedGroup, expandedGroup] = delivered.mock.lastCall![0];
    expect(unchangedGroup).toBe(completeGroup);
    expect(expandedGroup).not.toBe(partialGroup);
    expect(expandedGroup.map(({ id }: Media) => id)).toEqual(['card-120', 'appended-card']);
  });

  it('keeps earlier Full-view batches stable after the next page appends', async () => {
    const fetchMedia = jest.mocked(getMediaPageAction);
    fetchMedia.mockReset()
      .mockResolvedValueOnce(page(['first-batch'], true))
      .mockResolvedValueOnce(page(['second-batch'], true))
      .mockResolvedValueOnce(page(['third-batch']))
      .mockResolvedValueOnce(page(['updated-third-batch']));
    const delivered = jest.fn();

    render(<SWRConfig value={{ provider: () => new Map() }}>
      <InfiniteMediaScroll cacheKey="stable-full-batches" initialOffset={0}
        itemsPerPage={2} startImmediately useCachedMedia={false}
      >
        {({ key, photos, revalidateMedia }) => {
          delivered(photos, revalidateMedia);
          return <div key={key}>{photos.map(photo => <span key={photo.id}>{photo.id}</span>)}</div>;
        }}
      </InfiniteMediaScroll>
    </SWRConfig>);

    await screen.findByText('first-batch');
    const [firstPhotos, refresh] = delivered.mock.lastCall!;
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByText('second-batch');
    const [secondPhotos] = delivered.mock.lastCall!;
    delivered.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByText('third-batch');

    expect(delivered.mock.calls.at(-3)?.[0]).toBe(firstPhotos);
    expect(delivered.mock.calls.at(-2)?.[0]).toBe(secondPhotos);
    expect(delivered.mock.lastCall?.[1]).toBe(refresh);
    await act(async () => { await refresh('third-batch'); });
    expect(await screen.findByText('updated-third-batch')).toBeTruthy();
    expect(fetchMedia.mock.calls.map(([options]) => options.offset)).toEqual([0, 2, 4, 4]);
  });

  it.each([false, true])('rebuilds deduplication after an earlier page changes (grid: %s)', async grid => {
    const fetchMedia = jest.mocked(getMediaPageAction);
    fetchMedia.mockReset()
      .mockResolvedValueOnce({ photos: [media('stale-card', '/shared')], hasMore: true })
      .mockResolvedValueOnce({ photos: [media('later-copy', '/SHARED'), media('last-card')], hasMore: false })
      .mockResolvedValueOnce({ photos: [media('fresh-card', '/updated')], hasMore: true });

    render(<SWRConfig value={{ provider: () => new Map() }}>
      <RevalidationFeed initialGridPhotos={grid ? [] : undefined} />
    </SWRConfig>);

    expect(await screen.findByText('stale-card')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('last-card')).toBeTruthy();
    expect(screen.queryByText('later-copy')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Refresh loaded page' })[0]);

    expect(await screen.findByText('fresh-card')).toBeTruthy();
    expect(screen.getByText('later-copy')).toBeTruthy();
    expect(screen.queryByText('stale-card')).toBeNull();
  });

  it('continues past short and empty pages until the source is exhausted', async () => {
    const fetchMedia = jest.mocked(getMediaPageAction);
    fetchMedia
      .mockClear()
      .mockResolvedValueOnce(page(['short-page-card'], true))
      .mockResolvedValueOnce(page([], true))
      .mockResolvedValueOnce(page(['last-a', 'last-b']));

    render(<SWRConfig value={{ provider: () => new Map() }}>
      {feed('short-and-empty-pages')}
    </SWRConfig>);

    const onExhausted = jest.fn();
    window.addEventListener('media-feed-exhausted', onExhausted);
    try {
      await screen.findByText('short-page-card');
      fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
      await waitFor(() => expect(screen
        .getAllByRole('button', { name: 'Next page' })).toHaveLength(2));
      expect(onExhausted).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
      expect(await screen.findByText('last-b')).toBeTruthy();
      expect(screen.getByText('short-page-card')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
      expect(fetchMedia.mock.calls.map(([options]) => options.offset))
        .toEqual([0, 2, 4]);
      expect(onExhausted).toHaveBeenCalledWith(expect.objectContaining({
        detail: {
          cacheKey: 'short-and-empty-pages',
          feedKey: expect.stringContaining('short-and-empty-pages'),
          href: location.href,
        },
      }));
    } finally {
      window.removeEventListener('media-feed-exhausted', onExhausted);
    }
  });

  it.each([false, true])('preserves the pre-hide position through a browser scroll reset (user scrolls first: %s)', userScrolls => {
    jest.useFakeTimers();
    const initialUrl = location.href;
    window.history.replaceState(null, '', '/grid');
    const scrollY = jest.replaceProperty(window, 'scrollY', 640);
    const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const raf = jest.spyOn(window, 'requestAnimationFrame');
    const probe = render(<ScrollRestorationProbe />);
    const key = scrollStorageKey();
    try {
      hidden.mockReturnValue(true);
      fireEvent(document, new Event('visibilitychange'));
      expect(window.sessionStorage.getItem(key)).toBe('{"top":640}');
      scrollY.replaceValue(0);
      fireEvent.scroll(window);
      fireEvent(window, new Event('pagehide'));
      expect(window.sessionStorage.getItem(key)).toBe('{"top":640}');

      hidden.mockReturnValue(false);
      raf.mockClear();
      fireEvent(document, new Event('visibilitychange'));
      fireEvent(document, new Event('visibilitychange'));
      expect(raf).toHaveBeenCalledTimes(1);
      if (userScrolls) { fireEvent.wheel(window); }
      act(() => { jest.advanceTimersByTime(20); });
      fireEvent(window, new Event('pageshow'));
      if (userScrolls) { expect(scrollTo).not.toHaveBeenCalled(); }
      else {
        expect(scrollTo).toHaveBeenCalledTimes(1);
        expect(scrollTo).toHaveBeenCalledWith({ top: 640, behavior: 'auto' });
      }
    } finally {
      probe.unmount();
      window.sessionStorage.removeItem(key);
      window.history.replaceState(null, '', initialUrl);
      raf.mockRestore();
      scrollY.restore();
      scrollTo.mockRestore();
      hidden.mockRestore();
      jest.useRealTimers();
    }
  });

  it('avoids storage reads during scroll and preserves a clicked anchor over a pending save', () => {
    jest.useFakeTimers();
    const initialUrl = location.href;
    window.history.replaceState(null, '', '/grid?scroll-check');
    const scrollY = jest.replaceProperty(window, 'scrollY', 0);
    const getItem = jest.spyOn(Storage.prototype, 'getItem');
    const setItem = jest.spyOn(Storage.prototype, 'setItem');
    const idleDescriptor = Object.getOwnPropertyDescriptor(window, 'requestIdleCallback');
    const cancelDescriptor = Object.getOwnPropertyDescriptor(window, 'cancelIdleCallback');
    let saveWhenIdle!: IdleRequestCallback;
    const requestIdle = jest.fn((callback: IdleRequestCallback) => { saveWhenIdle = callback; return 1; });
    Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: requestIdle });
    Object.defineProperty(window, 'cancelIdleCallback', { configurable: true, value: jest.fn() });
    const probe = render(<ScrollRestorationProbe />);
    const key = scrollStorageKey();
    try {
      getItem.mockClear();
      scrollY.replaceValue(420);
      fireEvent.scroll(window);
      act(() => { jest.advanceTimersByTime(20); });
      expect(requestIdle).toHaveBeenCalledWith(expect.any(Function), { timeout: 350 });
      expect(setItem.mock.calls.some(([storageKey]) => storageKey === key)).toBe(false);
      scrollY.replaceValue(580);
      fireEvent.scroll(window);
      rememberMediaScrollPosition('selected-card');
      act(() => { saveWhenIdle({ didTimeout: false, timeRemaining: () => 10 }); });
      expect(getItem).not.toHaveBeenCalledWith(key);
      expect(window.sessionStorage.getItem(key)).toBe('{"top":580,"anchorId":"selected-card"}');
    } finally {
      probe.unmount();
      window.sessionStorage.removeItem(key);
      window.history.replaceState(null, '', initialUrl);
      getItem.mockRestore();
      setItem.mockRestore();
      if (idleDescriptor) { Object.defineProperty(window, 'requestIdleCallback', idleDescriptor); }
      else { Reflect.deleteProperty(window, 'requestIdleCallback'); }
      if (cancelDescriptor) { Object.defineProperty(window, 'cancelIdleCallback', cancelDescriptor); }
      else { Reflect.deleteProperty(window, 'cancelIdleCallback'); }
      scrollY.restore();
      jest.useRealTimers();
    }
  });

  it('listens for scroll gestures only until the pending restoration is cancelled', () => {
    jest.useFakeTimers();
    const initialUrl = location.href;
    window.history.replaceState(null, '', '/grid?restore-input-check');
    ensureLegacyHistoryTracking();
    const addListener = jest.spyOn(window, 'addEventListener');
    const removeListener = jest.spyOn(window, 'removeEventListener');
    const probe = render(<ScrollRestorationProbe key="initial" />);
    const key = scrollStorageKey();
    try {
      expect(addListener.mock.calls.some(([type]) => type === 'touchmove')).toBe(false);
      window.sessionStorage.setItem(key, JSON.stringify({ top: 0, anchorId: 'pending-card' }));
      probe.rerender(<ScrollRestorationProbe key="restoring" />);
      const listener = addListener.mock.calls.find(([type]) => type === 'touchmove')?.[1];
      expect(listener).toBeDefined();
      fireEvent.touchMove(window);
      expect(removeListener).toHaveBeenCalledWith('touchmove', listener);
      expect(JSON.parse(window.sessionStorage.getItem(key)!)).not.toHaveProperty('anchorId');
    } finally {
      probe.unmount();
      window.sessionStorage.removeItem(key);
      window.history.replaceState(null, '', initialUrl);
      addListener.mockRestore();
      removeListener.mockRestore();
      jest.useRealTimers();
    }
  });

  it('saves and restores query-only visits without the Navigation API', async () => {
    const initialUrl = location.href;
    const firstUrl = '/search?query=first';
    const secondUrl = '/search?query=second';
    const scrollY = jest.replaceProperty(window, 'scrollY', 0);
    const scrollHeight = jest.spyOn(
      document.documentElement, 'scrollHeight', 'get',
    ).mockReturnValue(window.innerHeight + 2000);
    const scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    window.history.replaceState(null, '', firstUrl);
    const probe = render(<ScrollRestorationProbe />);
    try {
      expect(currentHistoryKey()).toBeTruthy();
      const firstKey = scrollStorageKey();
      scrollY.replaceValue(330);
      fireEvent.scroll(window);
      expect(window.sessionStorage.getItem(firstKey)).toBeNull();

      await act(async () => { window.history.pushState(null, '', secondUrl); });
      expect(window.sessionStorage.getItem(firstKey)).toBe('{"top":330}');
      const secondKey = scrollStorageKey();
      expect(secondKey).not.toBe(firstKey);
      scrollY.replaceValue(780);
      fireEvent.scroll(window);
      await waitFor(() => expect(window.sessionStorage.getItem(secondKey)).toBe('{"top":780}'));

      await act(async () => {
        const travelled = new Promise<void>(resolve =>
          window.addEventListener('popstate', () => resolve(), { once: true }));
        window.history.back();
        await travelled;
      });
      expect(location.pathname + location.search).toBe(firstUrl);
      expect(scrollTo).toHaveBeenLastCalledWith({ top: 330, behavior: 'auto' });

      scrollY.replaceValue(330);
      await act(async () => {
        const travelled = new Promise<void>(resolve =>
          window.addEventListener('popstate', () => resolve(), { once: true }));
        window.history.forward();
        await travelled;
      });
      expect(location.pathname + location.search).toBe(secondUrl);
      expect(scrollTo).toHaveBeenLastCalledWith({ top: 780, behavior: 'auto' });
    } finally {
      probe.unmount();
      window.history.replaceState(null, '', initialUrl);
      window.sessionStorage.clear();
      scrollTo.mockRestore();
      scrollHeight.mockRestore();
      scrollY.restore();
    }
  });

  it('keeps grid entrance motion available on new entries and Back', () => {
    const grid = <MediaGridContainer cacheKey="grid-entrance" photos={[media('a')]} count={1} />;
    const fresh = render(grid);
    expect(screen.getByTestId('grid').dataset.animate).toBe('true');
    fresh.unmount();

    const scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const key = scrollStorageKey();
    window.sessionStorage.setItem(key, JSON.stringify({ top: 300 }));
    try {
      mockGridRender.mockClear();
      const restored = render(grid);
      expect(screen.getByTestId('grid').dataset.animate).toBe('true');
      expect(mockGridRender).toHaveBeenCalledTimes(1);
      restored.rerender(
        <MediaGridContainer cacheKey="grid-entrance" photos={[media('a'), media('b')]} count={2} />,
      );
      expect(screen.getByTestId('grid').dataset.animate).toBe('true');
      restored.unmount();
    } finally {
      window.sessionStorage.removeItem(key);
      scrollTo.mockRestore();
    }
  });

  it('waits for the search results to commit before restoring the entry', async () => {
    const initialUrl = location.href;
    const scrollTop = jest.replaceProperty(window, 'scrollY', 0);
    const scrollHeight = jest.spyOn(document.documentElement, 'scrollHeight', 'get')
      .mockReturnValue(window.innerHeight + 2000);
    const scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const offsetTop = jest.spyOn(HTMLElement.prototype, 'offsetTop', 'get')
      .mockImplementation(function(this: HTMLElement) {
        return Number(this.dataset.layoutTop ?? 0);
      });
    window.history.replaceState(null, '', '/search?query=first');
    const probe = render(<SearchScrollRestorationProbe query="first" anchorTop={1050} />);
    try {
      const firstKey = scrollStorageKey();
      const firstPosition = { top: 1000, anchorId: 'shared', anchorOffset: 50 };
      window.sessionStorage.setItem(firstKey, JSON.stringify(firstPosition));
      window.history.pushState(null, '', '/search?query=second');
      const secondKey = scrollStorageKey();
      const secondPosition = { top: 500, anchorId: 'still-loading', anchorOffset: 50 };
      window.sessionStorage.setItem(secondKey, JSON.stringify(secondPosition));
      probe.rerender(<SearchScrollRestorationProbe query="second" anchorTop={200} />);
      scrollTop.replaceValue(500);
      window.dispatchEvent(new Event('pagehide'));
      scrollTo.mockClear();

      await act(async () => {
        const travelled = new Promise<void>(resolve => {
          window.addEventListener('popstate', () => {
            scrollTop.replaceValue(250);
            fireEvent.pointerDown(window);
            window.dispatchEvent(new Event('pageshow'));
            resolve();
          }, { once: true });
        });
        window.history.back();
        await travelled;
      });
      expect(location.search).toBe('?query=first');
      expect(screen.getByText('second')).toBeTruthy();
      expect(scrollTo).not.toHaveBeenCalled();
      expect(window.sessionStorage.getItem(firstKey)).toBe(JSON.stringify(firstPosition));
      expect(window.sessionStorage.getItem(secondKey)).toBe(JSON.stringify(secondPosition));
      expect(document.documentElement.dataset.mediaScrollRestoring).toBeUndefined();

      probe.rerender(<SearchScrollRestorationProbe query="first" anchorTop={1050} />);
      expect(scrollTo).toHaveBeenLastCalledWith({ top: 1000, behavior: 'auto' });
      expect(window.sessionStorage.getItem(firstKey)).toBe('{"top":1000}');
    } finally {
      probe.unmount();
      window.history.replaceState(null, '', initialUrl);
      window.sessionStorage.clear();
      scrollTop.restore();
      scrollHeight.mockRestore();
      offsetTop.mockRestore();
      scrollTo.mockRestore();
    }
  });

  it('retries restoration when the URL catches up after a search grid commit', async () => {
    const initialUrl = location.href;
    const scrollY = jest.replaceProperty(window, 'scrollY', 0);
    const scrollHeight = jest.spyOn(document.documentElement, 'scrollHeight', 'get')
      .mockReturnValue(window.innerHeight + 2000);
    const scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const offsetTop = jest.spyOn(HTMLElement.prototype, 'offsetTop', 'get')
      .mockImplementation(function(this: HTMLElement) {
        return Number(this.dataset.layoutTop ?? 0);
      });
    window.history.replaceState(null, '', '/search?query=first');
    const probe = render(<SearchScrollRestorationProbe query="second" anchorTop={1050} />);
    try {
      window.history.pushState(null, '', '/search?query=second');
      const key = scrollStorageKey();
      window.sessionStorage.setItem(key, JSON.stringify({
        top: 1000, anchorId: 'shared', anchorOffset: 50,
      }));
      await act(async () => { await Promise.resolve(); });

      expect(scrollTo).toHaveBeenLastCalledWith({ top: 1000, behavior: 'auto' });
      expect(window.sessionStorage.getItem(key)).toBe('{"top":1000}');
    } finally {
      probe.unmount();
      window.history.replaceState(null, '', initialUrl);
      window.sessionStorage.clear();
      scrollY.restore();
      scrollHeight.mockRestore();
      offsetTop.mockRestore();
      scrollTo.mockRestore();
    }
  });

  it('resumes a pending anchor after Back and Forward before a grid commit', async () => {
    const initialUrl = location.href;
    const scrollY = jest.replaceProperty(window, 'scrollY', 0);
    const scrollHeight = jest.spyOn(document.documentElement, 'scrollHeight', 'get')
      .mockReturnValue(window.innerHeight + 2000);
    const scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const offsetTop = jest.spyOn(HTMLElement.prototype, 'offsetTop', 'get')
      .mockImplementation(function(this: HTMLElement) {
        return Number(this.dataset.layoutTop ?? 0);
      });
    const traverse = (delta: number) => act(async () => {
      const changed = new Promise<void>(resolve =>
        window.addEventListener('popstate', () => resolve(), { once: true }));
      window.history.go(delta);
      await changed;
    });
    window.history.replaceState(null, '', '/search?query=first');
    const probe = render(<SearchScrollRestorationProbe query="first" anchorTop={0} />);
    try {
      window.history.pushState(null, '', '/search?query=second');
      const secondKey = scrollStorageKey();
      window.sessionStorage.setItem(secondKey, JSON.stringify({
        top: 500, anchorId: 'shared', anchorOffset: 50,
      }));
      probe.rerender(<SearchScrollRestorationProbe
        query="second" anchorTop={0} anchorId="loading"
      />);
      scrollY.replaceValue(500);
      expect(document.documentElement.dataset.mediaScrollRestoring).toBe('true');

      await traverse(-1);
      expect(location.search).toBe('?query=first');
      expect(document.documentElement.dataset.mediaScrollRestoring).toBeUndefined();
      // The second grid is still mounted when the browser returns to it.
      await traverse(1);
      expect(location.search).toBe('?query=second');
      await act(async () => probe.rerender(
        <SearchScrollRestorationProbe query="second" anchorTop={1050} />,
      ));

      await waitFor(() => {
        expect(scrollTo).toHaveBeenLastCalledWith({ top: 1000, behavior: 'auto' });
      });
      expect(window.sessionStorage.getItem(secondKey)).toBe('{"top":1000}');
    } finally {
      probe.unmount();
      window.history.replaceState(null, '', initialUrl);
      window.sessionStorage.clear();
      scrollY.restore();
      scrollHeight.mockRestore();
      offsetTop.mockRestore();
      scrollTo.mockRestore();
    }
  });

  it('releases restoration when a static feed has no saved card', () => {
    const scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const key = scrollStorageKey();
    window.sessionStorage.setItem(key, JSON.stringify({
      top: 900,
      anchorId: 'removed-card',
      anchorOffset: 24,
    }));
    try {
      const view = render(
        <MediaGridContainer
          cacheKey="static-restore"
          photos={[media('visible-card')]}
          count={1}
        />,
      );
      expect(document.documentElement.dataset.mediaScrollRestoring).toBeUndefined();
      expect(window.sessionStorage.getItem(key)).toBe('{"top":0}');
      view.unmount();
    } finally {
      window.sessionStorage.removeItem(key);
      delete document.documentElement.dataset.mediaScrollRestoring;
      scrollTo.mockRestore();
    }
  });

  it('wakes restored rows when the browser already reached the saved offset', () => {
    const scrollY = jest.replaceProperty(window, 'scrollY', 900);
    const scrollHeight = jest.spyOn(document.documentElement, 'scrollHeight', 'get')
      .mockReturnValue(window.innerHeight + 1800);
    const scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const onRestored = jest.fn();
    const key = scrollStorageKey();
    window.sessionStorage.setItem(key, JSON.stringify({ top: 900 }));
    function RestoredGrid() {
      const ref = useRef<HTMLDivElement>(null);
      useMediaScrollRestoration('native-offset', false, false, undefined, ref);
      return <div ref={ref} />;
    }
    window.addEventListener(MEDIA_FEED_SCROLL_RESTORED_EVENT, onRestored);
    try {
      const view = render(<RestoredGrid />);
      expect(scrollTo).not.toHaveBeenCalled();
      expect(onRestored).toHaveBeenCalledTimes(1);
      expect(document.documentElement.dataset.mediaScrollRestoring).toBeUndefined();
      view.unmount();
    } finally {
      window.removeEventListener(MEDIA_FEED_SCROLL_RESTORED_EVENT, onRestored);
      scrollY.restore();
      scrollHeight.mockRestore();
      scrollTo.mockRestore();
      window.sessionStorage.removeItem(key);
    }
  });

  it('coalesces delayed anchor checks into one animation frame', async () => {
    const scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    let nextFrame: FrameRequestCallback | undefined;
    const requestFrame = jest.spyOn(window, 'requestAnimationFrame')
      .mockImplementation(callback => { nextFrame = callback; return 1; });
    const cancelFrame = jest.spyOn(window, 'cancelAnimationFrame')
      .mockImplementation(() => undefined);
    const key = scrollStorageKey();
    window.sessionStorage.setItem(key, JSON.stringify({
      top: 900, anchorId: 'delayed-card', anchorOffset: 24,
    }));
    const view = render(<KeyedScrollRestorationProbe />);
    try {
      expect(requestFrame).toHaveBeenCalledTimes(1);
      await act(async () => {
        const card = document.createElement('a');
        card.dataset.mediaId = 'delayed-card';
        Object.defineProperty(card, 'offsetTop', { value: 924 });
        view.container.append(card);
      });
      expect(requestFrame).toHaveBeenCalledTimes(1);
      act(() => nextFrame?.(0));
      expect(scrollTo).toHaveBeenLastCalledWith({ top: 900, behavior: 'auto' });
      expect(document.documentElement.dataset.mediaScrollRestoring).toBeUndefined();
    } finally {
      view.unmount();
      window.sessionStorage.removeItem(key);
      scrollTo.mockRestore();
      requestFrame.mockRestore();
      cancelFrame.mockRestore();
    }
  });

  it('keeps the saved card for the same Shuffle order and drops it when the order changes', () => {
    const scroll = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const scrollY = jest.replaceProperty(window, 'scrollY', 400);
    const oldSeed = 'a'.repeat(32);
    const newSeed = 'b'.repeat(32);
    ensureLegacyHistoryTracking();
    const key = scrollStorageKey();
    function ShuffleFeed({ seed }: { seed: string }) {
      const ref = useRef<HTMLDivElement>(null);
      useMediaScrollRestoration('shuffled-anchor', false, false, undefined, ref, seed);
      return <div ref={ref} data-shuffle-feed={seed}>
        {seed === oldSeed && <a data-media-id="old-card">Saved card</a>}
      </div>;
    }
    const first = render(<ShuffleFeed seed={oldSeed} />);
    try {
      const card = screen.getByText('Saved card');
      Object.defineProperty(card, 'offsetTop', { value: 450 });
      rememberMediaScrollPosition('old-card', card);
      const saved = window.sessionStorage.getItem(key)!;
      expect(JSON.parse(saved)).toMatchObject({ anchorId: 'old-card', shuffleSeed: oldSeed });
      first.unmount();

      const layout = jest.spyOn(HTMLElement.prototype, 'offsetTop', 'get')
        .mockImplementation(function (this: HTMLElement) { return this.dataset.mediaId === 'old-card' ? 500 : 0; });
      try {
        const view = render(<ShuffleFeed seed={oldSeed} />);
        expect(scroll).toHaveBeenLastCalledWith({ top: 450, behavior: 'auto' });
        window.sessionStorage.setItem(key, saved);
        view.rerender(<ShuffleFeed seed={newSeed} />);
        expect(scroll).toHaveBeenLastCalledWith({ top: 0, left: 0, behavior: 'instant' });
        expect(document.documentElement.dataset.mediaScrollRestoring).toBeUndefined();
        expect(JSON.parse(window.sessionStorage.getItem(key)!)).toEqual({ top: 0, shuffleSeed: newSeed });
        view.unmount();
      } finally {
        layout.mockRestore();
      }
    } finally {
      first.unmount();
      window.sessionStorage.removeItem(key);
      scrollY.restore();
      scroll.mockRestore();
    }
  });

  it('waits for the saved card without repeating restoration for preview mounts', async () => {
    const scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    let nextFrame: FrameRequestCallback | undefined;
    const requestFrame = jest.spyOn(window, 'requestAnimationFrame')
      .mockImplementation(callback => { nextFrame = callback; return 1; });
    const originalResizeObserver = globalThis.ResizeObserver;
    const observeSize = jest.fn();
    const disconnectSize = jest.fn();
    globalThis.ResizeObserver = jest.fn(() => ({
      observe: observeSize, disconnect: disconnectSize,
    })) as unknown as typeof ResizeObserver;
    const key = scrollStorageKey();
    window.sessionStorage.setItem(key, JSON.stringify({
      top: 900, anchorId: 'delayed-card', anchorOffset: 24,
    }));
    function Feed() {
      const ref = useRef<HTMLDivElement>(null);
      useMediaScrollRestoration('scoped-feed', false, false, undefined, ref);
      return <div ref={ref} data-testid="feed" />;
    }
    const view = render(<><aside data-testid="sidebar" /><Feed /></>);
    const makeCard = (top: number) => {
      const element = document.createElement('a');
      element.dataset.mediaId = 'delayed-card';
      Object.defineProperty(element, 'offsetTop', { value: top });
      return element;
    };
    try {
      const feed = view.getByTestId('feed');
      expect(observeSize).toHaveBeenCalledWith(feed);
      act(() => nextFrame?.(0));
      expect(requestFrame).toHaveBeenCalledTimes(1);
      await act(async () => { view.getByTestId('sidebar').append(makeCard(100)); });
      await act(async () => {
        const preview = document.createElement('div');
        preview.append(document.createElement('img'), document.createElement('video'));
        feed.append(preview);
      });
      expect(requestFrame).toHaveBeenCalledTimes(1);
      expect(hasMediaScrollAnchor('delayed-card', 'scoped-feed')).toBe(false);
      expect(document.documentElement.dataset.mediaScrollRestoring).toBe('true');

      await act(async () => {
        const batch = document.createElement('div');
        batch.append(makeCard(924));
        feed.append(batch);
      });
      expect(requestFrame).toHaveBeenCalledTimes(2);
      expect(hasMediaScrollAnchor('delayed-card', 'scoped-feed')).toBe(true);
      act(() => nextFrame?.(0));
      expect(scrollTo).toHaveBeenLastCalledWith({ top: 900, behavior: 'auto' });
      expect(document.documentElement.dataset.mediaScrollRestoring).toBeUndefined();
      expect(disconnectSize).toHaveBeenCalledTimes(1);
    } finally {
      view.unmount();
      globalThis.ResizeObserver = originalResizeObserver;
      window.sessionStorage.removeItem(key);
      scrollTo.mockRestore();
      requestFrame.mockRestore();
    }
  });

  it('settles a missing anchor when the matching infinite feed is exhausted', () => {
    const scrollTo = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const scrollHeight = jest.spyOn(
      document.documentElement, 'scrollHeight', 'get',
    ).mockReturnValue(window.innerHeight + 500);
    const key = scrollStorageKey();
    window.sessionStorage.setItem(key, JSON.stringify({
      top: 1200,
      anchorId: 'deleted-card',
      anchorOffset: 16,
    }));
    const view = render(<KeyedScrollRestorationProbe />);
    try {
      expect(document.documentElement.dataset.mediaScrollRestoring).toBe('true');
      act(() => window.dispatchEvent(new CustomEvent('media-feed-exhausted', {
        detail: { cacheKey: 'other-feed', href: `${location.origin}/` },
      })));
      expect(document.documentElement.dataset.mediaScrollRestoring).toBe('true');

      act(() => window.dispatchEvent(new CustomEvent('media-feed-exhausted', {
        detail: { cacheKey: 'feed', href: location.href },
      })));
      expect(document.documentElement.dataset.mediaScrollRestoring).toBeUndefined();
      expect(scrollTo).toHaveBeenLastCalledWith({ top: 500, behavior: 'auto' });
      expect(window.sessionStorage.getItem(key)).toBe('{"top":500}');
    } finally {
      view.unmount();
      window.sessionStorage.removeItem(key);
      delete document.documentElement.dataset.mediaScrollRestoring;
      scrollTo.mockRestore();
      scrollHeight.mockRestore();
    }
  });

  it.each([true, false])('keeps Back restoration alive only for matching committed pages (%s)', async matchingFeed => {
    jest.useFakeTimers();
    const scroll = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const key = scrollStorageKey();
    window.sessionStorage.setItem(key, JSON.stringify({
      top: 900, anchorId: 'late-card', anchorOffset: 24,
    }));
    const view = render(<KeyedScrollRestorationProbe />);
    try {
      act(() => jest.advanceTimersByTime(12_000));
      act(() => window.dispatchEvent(new CustomEvent(MEDIA_FEED_PAGE_COMMITTED_EVENT, {
        detail: { cacheKey: matchingFeed ? 'feed' : 'other-feed', href: location.href },
      })));
      act(() => jest.advanceTimersByTime(12_000));
      expect(document.documentElement.dataset.mediaScrollRestoring)
        .toBe(matchingFeed ? 'true' : undefined);

      const card = document.createElement('a');
      card.dataset.mediaId = 'late-card';
      Object.defineProperty(card, 'offsetTop', { value: 924 });
      await act(async () => { view.container.append(card); });
      act(() => jest.advanceTimersByTime(50));
      expect(scroll.mock.calls.some(([options]) => (options as ScrollToOptions).top === 900))
        .toBe(matchingFeed);
      expect(document.documentElement.dataset.mediaScrollRestoring).toBeUndefined();
    } finally {
      view.unmount();
      window.sessionStorage.removeItem(key);
      scroll.mockRestore();
      jest.useRealTimers();
    }
  });

  it('keeps distinct visits to the same search results independent', () => {
    const originalUrl = window.location.href;
    const navigation = Object.getOwnPropertyDescriptor(window, 'navigation');
    const currentEntry = { key: 'first' };
    Object.defineProperty(window, 'navigation', {
      configurable: true,
      value: { currentEntry },
    });
    try {
      window.history.replaceState(null, '', '/search?query=test');
      rememberMediaScrollPosition('first-card');
      currentEntry.key = 'second';
      rememberMediaScrollPosition('second-card');
      for (const [entry, card] of [
        ['first', 'first-card'], ['second', 'second-card'],
      ]) {
        const snapshot = window.sessionStorage.getItem(
          `media-panel:scroll:/search?query=test#${entry}`,
        );
        expect(JSON.parse(snapshot!)).toMatchObject({ anchorId: card });
      }
    } finally {
      if (navigation) { Object.defineProperty(window, 'navigation', navigation); }
      else { Reflect.deleteProperty(window, 'navigation'); }
      window.history.replaceState(null, '', originalUrl);
      window.sessionStorage.clear();
    }
  });

  it('captures the full-feed card anchor when only its media ID is supplied', () => {
    const key = scrollStorageKey();
    const { getByText } = render(
      <div data-media-id="large-card">
        <div>Media surface</div>
        <a href="#large-card" data-media-id="large-card">Media title</a>
      </div>,
    );
    Object.defineProperty(getByText('Media title'), 'offsetTop', {
      value: 640,
    });

    try {
      rememberMediaScrollPosition('large-card');
      expect(JSON.parse(window.sessionStorage.getItem(key)!)).toMatchObject({
        anchorId: 'large-card',
        anchorOffset: 640 - window.scrollY,
      });
    } finally {
      window.sessionStorage.removeItem(key);
    }
  });

  it('captures a fixed grid anchor without measuring the contained link', () => {
    const key = scrollStorageKey();
    const { getByText } = render(
      <div data-testid="grid-layout">
        <div className="media-grid-defer-paint" data-media-smart-preview-card>
          <a href="#grid-card" data-media-id="grid-card">Grid card</a>
        </div>
      </div>,
    );
    const link = getByText('Grid card');
    const layout = link.parentElement!.parentElement!;
    const measureLink = jest.fn(() => 0);
    Object.defineProperty(link, 'offsetTop', { get: measureLink });
    Object.defineProperty(layout, 'offsetTop', { value: 840 });
    try {
      rememberMediaScrollPosition('grid-card', link);
      expect(measureLink).not.toHaveBeenCalled();
      expect(JSON.parse(window.sessionStorage.getItem(key)!)).toMatchObject({
        anchorId: 'grid-card',
        anchorOffset: 840 - window.scrollY,
      });
    } finally {
      window.sessionStorage.removeItem(key);
    }
  });

  it.each([false, true])('uses the reserved dormant row (direct link: %s)', direct => {
    const key = scrollStorageKey();
    const anchor = <a href="#dormant" data-media-id="dormant" data-media-dormant-link
      data-preview-id="dormant">Dormant card</a>;
    const { getByText, getByTestId } = render(
      <div data-testid="dormant-group" data-media-grid-complete-group
        data-media-grid-layout-group="0" className="media-grid-dormant-group">
        <div /><div /><div />
        {direct ? anchor : <div>{anchor}</div>}
      </div>,
    );
    const group = getByTestId('dormant-group');
    const link = getByText('Dormant card');
    const measureTile = jest.fn(() => 0);
    Object.defineProperty(direct ? link : link.parentElement!, 'offsetTop', { get: measureTile });
    Object.defineProperty(group, 'offsetTop', { value: 840 });
    jest.spyOn(group, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 840, 400, 6590));
    const getStyle = window.getComputedStyle.bind(window);
    const style = jest.spyOn(window, 'getComputedStyle').mockImplementation((target, pseudo) =>
      target === group ? {
        contentVisibility: 'auto', rowGap: '10px', getPropertyValue: () => '2',
      } as unknown as CSSStyleDeclaration : getStyle(target, pseudo));
    try {
      rememberMediaScrollPosition('dormant', link);
      expect(measureTile).not.toHaveBeenCalled();
      expect(JSON.parse(window.sessionStorage.getItem(key)!)).toMatchObject({
        anchorId: 'dormant', anchorOffset: 950 - window.scrollY,
      });
    } finally {
      style.mockRestore();
      window.sessionStorage.removeItem(key);
    }
  });

  it('retains collection filters and page offsets in a restored feed', async () => {
    const fetchMedia = jest.mocked(getMediaPageAction);
    fetchMedia.mockResolvedValue(page(['album-card']));
    const album = { id: 'a', slug: 'summer__trips', title: 'Summer trips' };
    render(<SWRConfig value={{ provider: () => new Map() }}>
      <InfiniteMediaScroll
        cacheKey="album-summer__trips"
        album={album}
        initialOffset={4}
        itemsPerPage={2}
        startImmediately
        useCachedMedia={false}
        restoreCachedPagesOnRemount
      >
        {({ photos }) => photos.map(photo => <span key={photo.id}>{photo.id}</span>)}
      </InfiniteMediaScroll>
    </SWRConfig>);
    await screen.findByText('album-card');
    expect(fetchMedia).toHaveBeenCalledWith(
      expect.objectContaining({ album, offset: 4 }), false,
    );
  });

  it.each(['card', 'offset'])('restores a saved %s into a new cache and only fetches the unseen page', async savedBy => {
    const fetchMedia = jest.mocked(getMediaPageAction);
    fetchMedia.mockImplementation(async options => options.offset === 0
      ? page(['first-a', 'first-b'], true)
      : page(['deep-card', 'second-b'], true));

    const first = render(<SWRConfig value={{ provider: () => new Map() }}>
      {feed(`restored-from-${savedBy}`)}
    </SWRConfig>);
    await screen.findByText('first-a');
    fireEvent.click(screen.getByText('Next page'));
    const anchor = await screen.findByText('deep-card');
    const savedKey = scrollStorageKey();
    if (savedBy === 'card') { rememberMediaScrollPosition('deep-card', anchor); }
    else { window.sessionStorage.setItem(savedKey, JSON.stringify({ top: 900 })); }
    first.unmount();

    fetchMedia.mockClear().mockResolvedValue(page(['next-unseen-card']));
    const view = render(<SWRConfig value={{ provider: () => new Map() }}>
      {feed(`restored-from-${savedBy}`)}
    </SWRConfig>);
    try {
      expect(screen.getByText('deep-card')).toBeTruthy();
      const loadMore = await screen.findByRole('button', { name: 'Load more', busy: false });
      expect(fetchMedia).not.toHaveBeenCalled();
      fireEvent.click(loadMore);
      expect(await screen.findByText('next-unseen-card')).toBeTruthy();
      expect(fetchMedia.mock.calls.map(([options]) => options.offset)).toEqual([4]);
    } finally {
      view.unmount();
      window.sessionStorage.removeItem(savedKey);
    }
  });

  it('reuses the cached grid merge on Back and renders the latest initial card data', async () => {
    const fetchMedia = jest.mocked(getMediaPageAction);
    const deep = media('remembered-result');
    const readDeepUrl = jest.fn(() => '/remembered-result');
    Object.defineProperty(deep, 'url', { get: readDeepUrl, enumerable: false });
    fetchMedia.mockReset().mockResolvedValueOnce({ photos: [deep], hasMore: false });

    const grid = (initial: Media[]) => <SWRConfig value={{ provider: () => new Map() }}>
      <InfiniteMediaScroll
        cacheKey="resume-merged-grid"
        initialOffset={0}
        itemsPerPage={2}
        initialGridPhotos={initial}
        startImmediately
        restoreCachedPagesOnRemount
        useCachedMedia={false}
      >
        {({ photos, initialViewportCardIndex }) => photos.map((photo, index) => <span key={photo.id}
          data-initial-viewport={index === initialViewportCardIndex ? 'true' : undefined}>
          {photo.id === 'initial-card' ? photo.url : photo.id}
        </span>)}
      </InfiniteMediaScroll>
    </SWRConfig>;

    const first = render(grid([media('initial-card', '/original-poster')]));
    await screen.findByText('remembered-result');
    expect(readDeepUrl).toHaveBeenCalledTimes(1);
    first.unmount();

    fetchMedia.mockImplementation(() => new Promise<MediaPage>(() => undefined));
    const savedKey = scrollStorageKey();
    window.sessionStorage.setItem(savedKey, JSON.stringify({
      top: 5000, anchorId: deep.id,
    }));
    try {
      render(grid([media('initial-card', '/updated-poster')]));
      expect(screen.getByText('/updated-poster')).toBeTruthy();
      expect(screen.getByText('remembered-result').dataset.initialViewport).toBe('true');
      expect(readDeepUrl).toHaveBeenCalledTimes(1);
    } finally {
      window.sessionStorage.removeItem(savedKey);
    }
  });

  it('restores a deep card before waiting for a new page response', async () => {
    const fetchMedia = jest.mocked(getMediaPageAction);
    fetchMedia.mockImplementation(async options => options.offset === 0
      ? page(['first-a', 'first-b'], true)
      : page(['deep-card', 'second-b']));
    const first = render(<SWRConfig value={{ provider: () => new Map() }}>
      <RestoredFeed />
    </SWRConfig>);
    await screen.findByText('first-a');
    fireEvent.click(screen.getByText('Next page'));
    await screen.findByText('deep-card');
    first.unmount();

    const scrollTo = jest.fn();
    const priorScrollTo = window.scrollTo;
    const priorScrollY = window.scrollY;
    const priorOffsetTop = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype, 'offsetTop',
    );
    window.scrollTo = scrollTo;
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
    Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
      configurable: true,
      get() { return this.textContent === 'deep-card' ? 1400 : 0; },
    });
    window.sessionStorage.setItem(
      scrollStorageKey(),
      JSON.stringify({ top: 1350, anchorId: 'deep-card', anchorOffset: 50 }),
    );
    fetchMedia.mockImplementation(() => new Promise<MediaPage>(() => undefined));
    try {
      render(<SWRConfig value={{ provider: () => new Map() }}>
        <RestoredFeed />
      </SWRConfig>);
      expect(screen.getByText('deep-card')).toBeTruthy();
      expect(scrollTo).toHaveBeenCalledWith({ top: 1350, behavior: 'auto' });
    } finally {
      window.scrollTo = priorScrollTo;
      Object.defineProperty(window, 'scrollY', {
        configurable: true,
        value: priorScrollY,
      });
      if (priorOffsetTop) {
        Object.defineProperty(HTMLElement.prototype, 'offsetTop', priorOffsetTop);
      }
      window.sessionStorage.clear();
    }
  });

  it('loads an uncached anchor even when the old offset is above the sentinel', async () => {
    const cacheKey = 'restore-above-sentinel';
    const fetchMedia = jest.mocked(getMediaPageAction);
    fetchMedia.mockClear();
    fetchMedia.mockImplementation(async ({ offset }) => {
      if (offset === 0) { return page(['first-card'], true); }
      if (offset === 2) { return page(['next-card'], true); }
      if (offset === 4) { return page(['saved-card'], true); }
      throw new Error('Loaded another page after restoring the anchor');
    });

    const RestoringFeed = () => {
      useMediaScrollRestoration(cacheKey);
      return <InfiniteMediaScroll cacheKey={cacheKey} initialOffset={0} itemsPerPage={2}>
        {({ photos }) => photos.map(photo => <span key={photo.id} data-media-id={photo.id}>
          {photo.id}
        </span>)}
      </InfiniteMediaScroll>;
    };
    const height = jest.spyOn(document.documentElement, 'scrollHeight', 'get')
      .mockReturnValue(11_000);
    const scroll = jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const layout = jest.spyOn(HTMLElement.prototype, 'offsetTop', 'get')
      .mockImplementation(function(this: HTMLElement) {
        return this.dataset.mediaId === 'saved-card' ? 9_000 : 0;
      });
    ensureLegacyHistoryTracking();
    const key = scrollStorageKey();
    window.sessionStorage.setItem(key, JSON.stringify({
      top: 300, anchorId: 'saved-card', anchorOffset: 40,
    }));
    const onPageCommitted = jest.fn();
    window.addEventListener(MEDIA_FEED_PAGE_COMMITTED_EVENT, onPageCommitted);
    try {
      render(<SWRConfig value={{ provider: () => new Map() }}>
        <RestoringFeed />
      </SWRConfig>);
      expect(await screen.findByText('saved-card')).toBeTruthy();
      await waitFor(() => {
        expect(scroll).toHaveBeenLastCalledWith({ top: 8960, behavior: 'auto' });
        expect(document.documentElement.dataset.mediaScrollRestoring).toBeUndefined();
      });
      expect(fetchMedia.mock.calls.map(([options]) => options.offset))
        .toEqual([0, 2, 4]);
      expect(onPageCommitted).toHaveBeenCalledTimes(3);
    } finally {
      window.removeEventListener(MEDIA_FEED_PAGE_COMMITTED_EVENT, onPageCommitted);
      layout.mockRestore();
      height.mockRestore();
      scroll.mockRestore();
      window.sessionStorage.removeItem(key);
    }
  });
});

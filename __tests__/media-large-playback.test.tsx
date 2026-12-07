import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { Media } from '@/media';
import MediaLarge from '@/media/MediaLarge';
import { announceDetailNavigationStart, DETAIL_NAVIGATION_GRACE_MS } from '@/media/detail-navigation-status';
import useRecipeOverlay from '@/recipe/useRecipeOverlay';
import { getRecentGridPoster, rememberGridPoster } from '@/media/recent-grid-posters';
import { useDetailPreviewSuspended } from '@/media/detail-video-playback';
import { VideoPlaybackManager } from '@/utility/VideoPlaybackManager';

let mockVideoPreviewMode: 'smart' | 'off' = 'off';
let mockIsCommandKOpen = false;
let mockAreMediaMatted = false;
const mockRouter = { prefetch: jest.fn(), push: jest.fn() };

jest.mock('next/navigation', () => ({
  usePathname: () => '/full',
  useRouter: () => mockRouter,
}));
jest.mock('camelcase-keys', () => ({
  __esModule: true,
  default: (value: unknown) => value,
}));
jest.mock('../src/app/AppState', () => ({
  useAppState: () => ({
    videoPreviewMode: mockVideoPreviewMode,
    isCommandKOpen: mockIsCommandKOpen,
  }),
  useAppMediaState: () => ({
    videoPreviewMode: mockVideoPreviewMode,
    areMediaMatted: mockAreMediaMatted,
  }),
}));
jest.mock('../src/admin/AdminMediaMenu', () =>
  function MockAdminMediaMenu({ enableQuickEditShortcut }: {
    enableQuickEditShortcut?: boolean
  }) {
    return enableQuickEditShortcut ? <span data-testid="quick-edit-shortcut-owner" /> : null;
  });
jest.mock('../src/media/actions', () => ({}));
jest.mock('../src/media/media-poster-delivery', () => ({
  isGeneratedDrivePoster: (src?: string) => Boolean(src?.endsWith('-poster.jpg')),
}));
jest.mock('../src/share/ShareButton', () => () => null);
jest.mock('../src/utility/useElementHeight', () => () => 0);
jest.mock('../src/tag', () => ({
  TAG_PRIVATE: 'private',
  sortTagsArray: () => [],
}));
jest.mock('../src/auth/usePersonalFavorite', () => ({
  __esModule: true,
  default: () => ({}),
  usePersonalFavoriteIds: () => ({}),
}));

const photo = {
  id: 'video-under-test',
  mediaType: 'video',
  url: '/source.mp4',
  aspectRatio: 1.78,
  tags: [],
  categories: [],
  contentType: [],
  performers: [],
} as unknown as Media;

it('only listens for outside clicks while the Full card recipe overlay is open', () => {
  const add = jest.spyOn(document, 'addEventListener');
  const remove = jest.spyOn(document, 'removeEventListener');
  const overlay = document.createElement('div');
  const measure = jest.spyOn(overlay, 'getBoundingClientRect');
  const trigger = document.createElement('button');
  document.body.append(overlay, trigger);
  const ref = { current: overlay };
  const refTriggers = [{ current: trigger }];
  const view = renderHook(() => useRecipeOverlay({ ref, refTriggers }));
  try {
    expect(add.mock.calls.filter(([event]) => event === 'mousedown')).toHaveLength(0);
    expect(measure).not.toHaveBeenCalled();
    act(() => view.result.current.showRecipeOverlay());
    expect(measure).toHaveBeenCalledTimes(1);
    const [listener] = add.mock.calls.filter(([event]) => event === 'mousedown');
    expect(listener).toBeDefined();

    fireEvent.mouseDown(trigger);
    fireEvent.mouseDown(overlay);
    expect(view.result.current.isShowingRecipeOverlay).toBe(true);
    fireEvent.mouseDown(document.body);
    expect(view.result.current.isShowingRecipeOverlay).toBe(false);
    expect(remove).toHaveBeenCalledWith(...listener);
    expect(measure).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    overlay.remove();
    trigger.remove();
    add.mockRestore();
    remove.mockRestore();
  }
});

it('keeps the full player subtree out of unrelated AppState renders', () => {
  const readAspect = jest.fn(() => photo.aspectRatio);
  const item = { ...photo, get aspectRatio() { return readAspect(); } };
  const card = () => <MediaLarge photo={item} showTitle={false} />;
  const view = render(card());
  try {
    expect(readAspect).toHaveBeenCalled();
    readAspect.mockClear();
    mockIsCommandKOpen = true;
    view.rerender(card());
    expect(readAspect).not.toHaveBeenCalled();

    mockAreMediaMatted = true;
    view.rerender(card());
    expect(readAspect).toHaveBeenCalled();
  } finally {
    view.unmount();
    mockIsCommandKOpen = false;
    mockAreMediaMatted = false;
  }
});

it('reuses the grid poster in the detail player and falls back to Next image delivery', () => {
  const posterUrl = '/media/video-poster.jpg';
  const { container } = render(<MediaLarge
    photo={{ ...photo, posterUrl }} priority showTitle={false}
  />);
  const direct = container.querySelector<HTMLImageElement>('img')!;
  expect(new URL(direct.src).pathname).toBe(posterUrl);

  fireEvent.error(direct);
  const fallback = container.querySelector<HTMLImageElement>('img')!;
  expect(fallback).not.toBe(direct);
  const optimized = new URL(fallback.src);
  expect(optimized.pathname).toBe('/_next/image');
  expect(new URL(optimized.searchParams.get('url')!, window.location.href).pathname).toBe(posterUrl);
});

it.each(['photo', 'video'] as const)(
  'keeps the Full %s image eager and high priority with its prehydration reveal',
  mediaType => {
    const preloads = () => document.head.querySelectorAll('link[rel="preload"][as="image"]').length;
    const previousPreloads = preloads();
    const { container } = render(<MediaLarge photo={{
      ...photo, mediaType, url: mediaType === 'photo' ? '/full-photo.jpg' : photo.url,
      posterUrl: '/media/full-poster.jpg',
    }} priority showTitle={false} />);
    const image = container.querySelector('img')!;
    expect(image.getAttribute('loading')).toBe('eager');
    expect(image.getAttribute('fetchpriority')).toBe('high');
    expect(preloads()).toBe(previousPreloads);
    expect(image.classList.contains('z-[1]')).toBe(true);
    expect(image.parentElement!.querySelector('[aria-hidden="true"]')?.classList.contains('z-0'))
      .toBe(true);
  },
);

it('reuses a recently recovered Grid poster on the detail page and retries through the stable URL', () => {
  const posterUrl = '/media/grid-recovery-poster.jpg';
  const recoveredUrl = `${posterUrl}?posterRetry=1`;
  rememberGridPoster(posterUrl, recoveredUrl);
  const { container } = render(<MediaLarge photo={{ ...photo, posterUrl }} priority showTitle={false} />);
  const image = () => container.querySelector<HTMLImageElement>('img')!;

  expect(image().src).toBe(new URL(recoveredUrl, window.location.href).href);
  fireEvent.error(image());
  expect(image().src).toBe(new URL(posterUrl, window.location.href).href);
  expect(getRecentGridPoster(posterUrl)).toBeUndefined();

  fireEvent.error(image());
  const optimized = new URL(image().src);
  expect(optimized.pathname).toBe('/_next/image');
  expect(new URL(optimized.searchParams.get('url')!, window.location.href).pathname).toBe(posterUrl);
});

it('observes Full posters and sidebars only within the preload range', () => {
  const intersection = Object.getOwnPropertyDescriptor(window, 'IntersectionObserver');
  const resize = Object.getOwnPropertyDescriptor(window, 'ResizeObserver');
  const resizeTargets = new Set<Element>();
  const moveIntoRange = new Map<Element, (inRange: boolean) => void>();
  const moveIntoView = new Map<Element, (visible: boolean) => void>();
  class RangeObserver {
    constructor(private notify: IntersectionObserverCallback, private options?: IntersectionObserverInit) {}

    observe(target: Element) {
      const registry = this.options === undefined ? moveIntoView : moveIntoRange;
      if (this.options && !this.options.rootMargin?.startsWith('500px ')) { return; }
      registry.set(target, isIntersecting => this.notify(
        [{ target, isIntersecting, time: performance.now(),
          intersectionRect: new DOMRect(0, window.innerHeight + 20, 200, 150),
        } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver,
      ));
    }

    unobserve() {}
    disconnect() {}
  }
  class ImageObserver {
    private target?: Element;
    observe(target: Element) {
      this.target = target;
      resizeTargets.add(target);
    }
    unobserve(target: Element) { resizeTargets.delete(target); }
    disconnect() { if (this.target) { resizeTargets.delete(this.target); } }
  }
  Object.defineProperty(window, 'IntersectionObserver', { configurable: true, value: RangeObserver });
  Object.defineProperty(window, 'ResizeObserver', { configurable: true, value: ImageObserver });
  const view = render(<>{Array.from({ length: 12 }, (_, index) => <MediaLarge
    key={index}
    photo={{ ...photo, id: `full-${index}`, posterUrl: `/media/${index}-poster.jpg` }}
    showTitle={false}
    preloadFullVideoDownload={false}
  />)}</>);
  try {
    const posters = [...view.container.querySelectorAll('img')];
    const sidebars = [...view.container.querySelectorAll<HTMLElement>('.sticky.top-4.self-start')];
    expect(posters).toHaveLength(12);
    expect(sidebars).toHaveLength(12);
    expect(posters.every(poster => poster.getAttribute('loading') === 'lazy')).toBe(true);
    expect(posters.filter(poster => resizeTargets.has(poster))).toHaveLength(0);
    expect(sidebars.filter(sidebar => resizeTargets.has(sidebar))).toHaveLength(0);

    const poster = posters[6];
    const update = [...moveIntoRange].find(([target]) => target.contains(poster))?.[1];
    expect(update).toBeDefined();
    act(() => update!(true));
    expect(poster.getAttribute('loading')).toBe('eager');
    expect(poster.getAttribute('fetchpriority')).toBe('low');
    expect(posters.filter(image => resizeTargets.has(image))).toEqual([poster]);
    expect(sidebars.filter(sidebar => resizeTargets.has(sidebar))).toEqual([sidebars[6]]);
    expect(sidebars[6].style.getPropertyValue('--mask-color-start')).toBe('rgba(0, 0, 0, 1)');

    const setVisible = [...moveIntoView].find(([target]) => target.contains(poster))?.[1];
    expect(setVisible).toBeDefined();
    act(() => setVisible!(true));
    expect(poster.getAttribute('fetchpriority')).toBe('high');
    act(() => setVisible!(false));
    expect(poster.getAttribute('fetchpriority')).toBe('low');

    act(() => update!(false));
    expect(poster.getAttribute('loading')).toBe('lazy');
    expect(posters.filter(image => resizeTargets.has(image))).toHaveLength(0);
    expect(sidebars.filter(sidebar => resizeTargets.has(sidebar))).toHaveLength(0);
  } finally {
    view.unmount();
    if (intersection) { Object.defineProperty(window, 'IntersectionObserver', intersection); }
    else { Reflect.deleteProperty(window, 'IntersectionObserver'); }
    if (resize) { Object.defineProperty(window, 'ResizeObserver', resize); }
    else { Reflect.deleteProperty(window, 'ResizeObserver'); }
  }
});

it('warms only the current detail routes after a quick navigation and tab return', () => {
  jest.useFakeTimers();
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const online = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  mockRouter.prefetch.mockClear();
  const detail = (id: string, next: string) => <MediaLarge
    photo={{ ...photo, id }}
    swipeNextPath={next}
    swipePreviousPath={next}
    preloadFullVideoDownload={false}
    showTitle={false}
  />;
  const view = render(detail('first', '/abandoned-next'));
  try {
    expect(mockRouter.prefetch).not.toHaveBeenCalled();
    view.rerender(detail('second', '/current-next'));
    hidden.mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    act(() => { jest.advanceTimersByTime(500); });
    expect(mockRouter.prefetch).not.toHaveBeenCalled();

    hidden.mockReturnValue(false);
    online.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    act(() => { jest.advanceTimersByTime(500); });
    expect(mockRouter.prefetch).not.toHaveBeenCalled();

    online.mockReturnValue(true);
    fireEvent(window, new Event('online'));
    act(() => { jest.advanceTimersByTime(500); });
    expect(mockRouter.prefetch.mock.calls).toEqual([['/current-next']]);
    fireEvent(document, new Event('visibilitychange'));
    act(() => { jest.advanceTimersByTime(500); });
    expect(mockRouter.prefetch).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    hidden.mockRestore();
    online.mockRestore();
    jest.useRealTimers();
  }
});

it('skips abandoned prefetches across repeated detail navigation and warms one destination after a pause', () => {
  jest.useFakeTimers();
  mockRouter.prefetch.mockClear();
  const detail = (id: number) => <MediaLarge
    photo={{ ...photo, id: `detail-${id}` }}
    swipeNextPath={`/next-${id}`}
    swipePreviousPath={`/previous-${id}`}
    preloadFullVideoDownload={false}
    showTitle={false}
  />;
  const view = render(detail(0));
  try {
    for (let index = 1; index <= 12; index++) {
      act(() => { jest.advanceTimersByTime(100); });
      act(() => announceDetailNavigationStart('previous'));
      // Leave the old detail mounted long enough to catch a stale prefetch.
      act(() => { jest.advanceTimersByTime(650); });
      view.rerender(detail(index));
    }
    expect(mockRouter.prefetch).not.toHaveBeenCalled();
    act(() => { jest.advanceTimersByTime(650); });
    expect(mockRouter.prefetch.mock.calls).toEqual([['/previous-12']]);
  } finally {
    view.unmount();
    announceDetailNavigationStart('next');
    jest.useRealTimers();
  }
});

it('routes a swipe using only the current detail’s deferred paths', async () => {
  type Paths = { swipeNextPath: string };
  let resolveAbandoned!: (paths: Paths) => void;
  let resolveCurrent!: (paths: Paths) => void;
  const abandonedPaths = new Promise<Paths>(resolve => { resolveAbandoned = resolve; });
  const currentPaths = new Promise<Paths>(resolve => { resolveCurrent = resolve; });
  const detail = (id: string, deferredSwipePaths: Promise<Paths>) =>
    <MediaLarge photo={{ ...photo, id }} deferredSwipePaths={deferredSwipePaths}
      preloadFullVideoDownload={false} showTitle={false} />;
  mockRouter.push.mockClear();
  const view = render(detail('first', abandonedPaths));
  const swipe = () => {
    const surface = view.container.querySelector('.touch-pan-y')!;
    fireEvent.touchStart(surface, { touches: [{ clientX: 220, clientY: 150 }] });
    fireEvent.touchEnd(surface, { changedTouches: [{ clientX: 70, clientY: 150 }] });
  };
  view.rerender(detail('second', currentPaths));
  await act(async () => { resolveAbandoned({ swipeNextPath: '/abandoned' }); });
  swipe();
  expect(mockRouter.push).not.toHaveBeenCalled();

  await act(async () => { resolveCurrent({ swipeNextPath: '/current' }); });
  swipe();
  expect(mockRouter.push.mock.calls).toEqual([['/current', { scroll: false }]]);
});

it('waits for the selected video to start before warming a swipe destination', async () => {
  jest.useFakeTimers();
  mockRouter.prefetch.mockClear();
  const view = render(<MediaLarge
    photo={photo}
    swipeNextPath="/after-playback"
    preloadFullVideoDownload={false}
    showTitle={false}
  />);
  try {
    act(() => { jest.advanceTimersByTime(100); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Play video' })); });
    act(() => { jest.advanceTimersByTime(650); });
    expect(mockRouter.prefetch).not.toHaveBeenCalled();

    fireEvent.playing(view.container.querySelector('video[controls]')!);
    act(() => { jest.advanceTimersByTime(650); });
    expect(mockRouter.prefetch.mock.calls).toEqual([['/after-playback']]);
    fireEvent(document, new Event('visibilitychange'));
    act(() => { jest.advanceTimersByTime(650); });
    expect(mockRouter.prefetch).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it('shows the PiP control without rerendering the Full media card', () => {
  const isPiPEnabled = jest.spyOn(VideoPlaybackManager, 'isPiPEnabled').mockReturnValue(false);
  const readAspect = jest.fn(() => photo.aspectRatio);
  const item = { ...photo, get aspectRatio() { return readAspect(); } };
  const renderCard = () => render(<MediaLarge
    photo={item} showTitle={false} preloadFullVideoDownload={false}
  />);
  try {
    const unsupported = renderCard();
    expect(screen.queryByRole('button', { name: 'Picture in Picture' })).toBeNull();
    const unsupportedReads = readAspect.mock.calls.length;
    expect(unsupportedReads).toBeGreaterThan(0);
    unsupported.unmount();

    isPiPEnabled.mockReturnValue(true);
    readAspect.mockClear();
    const supported = renderCard();
    expect(screen.getByRole('button', { name: 'Picture in Picture' })).toBeTruthy();
    expect(readAspect).toHaveBeenCalledTimes(unsupportedReads);
    supported.unmount();
  } finally {
    isPiPEnabled.mockRestore();
  }
});

it('offers Document PiP and requests its window on the original click', async () => {
  const requestWindow = jest.fn().mockRejectedValue(new Error('Window blocked'));
  Object.defineProperty(window, 'documentPictureInPicture', {
    configurable: true, value: { requestWindow },
  });
  try {
    render(<MediaLarge photo={photo} showTitle={false} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Picture in Picture' }));
      expect(requestWindow).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText(/picture in picture did not open/i)).toBeTruthy();
  } finally {
    Reflect.deleteProperty(window, 'documentPictureInPicture');
  }
});

it('keeps the loaded captions when a closed language menu receives a late refresh', async () => {
  let finishRefresh!: (value: unknown) => void;
  const refreshBody = new Promise(resolve => { finishRefresh = resolve; });
  const english = { src: '/english.vtt', lang: 'en', label: 'English' };
  const fetchManifest = jest.spyOn(global, 'fetch')
    .mockResolvedValueOnce(new Response(JSON.stringify({ tracks: [english] })))
    .mockResolvedValueOnce({ ok: true, json: () => refreshBody } as Response);
  try {
    const view = render(<MediaLarge
      photo={photo}
      preloadSubtitleManifest
      preloadFullVideoDownload={false}
      showTitle={false}
    />);
    const language = await screen.findByRole('button', { name: 'Subtitle language' });
    expect(language.textContent).toBe('English');
    fireEvent.click(language);
    expect(fetchManifest).toHaveBeenCalledTimes(2);
    const signal = fetchManifest.mock.calls[1]?.[1]?.signal;
    expect(signal?.aborted).toBe(false);
    fireEvent.click(language);
    expect(signal?.aborted).toBe(true);
    await act(async () => { finishRefresh({ tracks: [{ src: '/late.vtt', label: 'Late' }] }); });
    expect(language.textContent).toBe('English');
    view.unmount();
  } finally {
    fetchManifest.mockRestore();
  }
});

it('reads persisted captions only when a passive Full card starts playback', async () => {
  window.localStorage.setItem('videoCaptionsOn', '1');
  const stored = jest.spyOn(Storage.prototype, 'getItem');
  const manifest = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({
    tracks: [{ src: '/english.vtt', lang: 'en', label: 'English' }],
  })));
  const view = render(<MediaLarge photo={photo} preloadFullVideoDownload={false} showTitle={false} />);
  try {
    expect(stored).not.toHaveBeenCalledWith('videoCaptionsOn');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Play video' })); });
    expect(stored).toHaveBeenCalledWith('videoCaptionsOn');
    expect(view.container.querySelector('video[controls] track[default]')?.getAttribute('srclang'))
      .toBe('en');
  } finally {
    view.unmount();
    stored.mockRestore();
    manifest.mockRestore();
    window.localStorage.removeItem('videoCaptionsOn');
  }
});

it('loads subtitles once at low priority while handing playback from inline to zoom', async () => {
  const fetchManifest = jest.spyOn(global, 'fetch').mockImplementation(() => new Promise(() => {}));
  const view = render(<MediaLarge photo={photo} preloadFullVideoDownload={false} showTitle={false} />);
  try {
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Play video' })); });
    const manifestRequests = () => fetchManifest.mock.calls.filter(([url]) => String(url).startsWith('/api/subtitles/'));
    expect(manifestRequests()).toHaveLength(1);
    expect(manifestRequests()[0][1]).toMatchObject({ priority: 'low' });
    const signal = manifestRequests()[0][1]?.signal;

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Expand video' })); });
    expect(screen.getByRole('button', { name: 'Close expanded video' })).toBeTruthy();
    expect(manifestRequests()).toHaveLength(1);
    expect(signal?.aborted).toBe(false);

    view.unmount();
    expect(signal?.aborted).toBe(true);
  } finally {
    view.unmount();
    fetchManifest.mockRestore();
  }
});

const renderWithDecodedPreview = () => {
  const bounds = jest.spyOn(Element.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(10, 10, 320, 180));
  mockVideoPreviewMode = 'smart';
  try {
    const { container } = render(<MediaLarge
      photo={{ ...photo, previewUrl: '/preview.mp4' }}
      showTitle={false}
      preloadFullVideoDownload={false}
      resolveOptimizedPlaybackUrl={false}
    />);
    const preview = container.querySelector<HTMLVideoElement>('video[src="/preview.mp4"]')!;
    fireEvent.loadedData(preview);
    return { container, preview };
  } finally {
    bounds.mockRestore();
  }
};

afterEach(() => { mockVideoPreviewMode = 'off'; });

it('gives only one responsive detail menu ownership of the Quick Edit shortcut', () => {
  const view = render(<>
    <MediaLarge photo={photo} showAdminKeyCommands preloadFullVideoDownload={false} />
    <MediaLarge photo={{ ...photo, id: 'feed-video' }} preloadFullVideoDownload={false} />
  </>);
  expect(view.getAllByTestId('quick-edit-shortcut-owner')).toHaveLength(1);
});

it('registers full-player listeners only after opening the full video', async () => {
  const add = jest.spyOn(HTMLMediaElement.prototype, 'addEventListener');
  try {
    const { container, preview } = renderWithDecodedPreview();
    const hasPiPListener = (video: HTMLVideoElement) => add.mock.calls.some(([name], index) =>
      name === 'enterpictureinpicture' && add.mock.contexts[index] === video);

    expect(hasPiPListener(preview)).toBe(false);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Play video' })); });
    expect(hasPiPListener(container.querySelector('video[controls]')!)).toBe(true);
  } finally {
    add.mockRestore();
  }
});

it('gives the main player priority while waiting and restores related previews on pause and playback', async () => {
  function RelatedPreviewGate() {
    const waiting = useDetailPreviewSuspended(photo.id);
    return <output data-testid="related-previews">{waiting ? 'hold' : 'autoplay'}</output>;
  }
  const view = render(<>
    <MediaLarge photo={photo} broadcastDetailVideoPlayback
      preloadFullVideoDownload={false} resolveOptimizedPlaybackUrl={false} />
    <RelatedPreviewGate />
  </>);
  const state = () => screen.getByTestId('related-previews').textContent;
  expect(state()).toBe('autoplay');
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Play video' })); });
  const main = view.container.querySelector<HTMLVideoElement>('video[controls]')!;
  expect(state()).toBe('hold');

  fireEvent.pause(main);
  expect(state()).toBe('autoplay');
  Object.defineProperty(main, 'paused', { value: false });
  fireEvent.play(main);
  expect(state()).toBe('hold');
  fireEvent.playing(main);
  expect(state()).toBe('autoplay');

  fireEvent.waiting(main);
  expect(state()).toBe('hold');
  fireEvent.ended(main);
  expect(state()).toBe('autoplay');
  expect(view.container.contains(main)).toBe(true);
});

it('keeps a warm preview moving under the centered spinner until the full video has a frame', async () => {
  const play = jest.mocked(HTMLMediaElement.prototype.play);
  const pause = jest.mocked(HTMLMediaElement.prototype.pause);
  play.mockClear();
  const { container, preview } = renderWithDecodedPreview();
  pause.mockClear();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Play video' })); });

  const full = container.querySelector<HTMLVideoElement>('video[controls]')!;
  expect(container.contains(preview)).toBe(true);
  expect(preview.autoplay && preview.muted).toBe(true);
  expect(play.mock.instances).toContain(preview);
  expect(pause.mock.instances).not.toContain(preview);
  const loading = screen.getByRole('status', { name: 'Loading video' });
  expect(loading.textContent).toBe('');
  expect(loading.querySelector('svg')).not.toBeNull();
  expect(full.classList.contains('opacity-0')).toBe(true);

  fireEvent.loadedData(full);
  expect(full.classList.contains('opacity-0')).toBe(false);
  expect(container.contains(preview)).toBe(false);
  expect(screen.getByRole('status', { name: 'Loading video' })).toBeTruthy();

  Object.defineProperty(full, 'paused', { value: false });
  Object.defineProperty(full, 'readyState', { value: HTMLMediaElement.HAVE_FUTURE_DATA });
  fireEvent.playing(full);
  expect(screen.queryByRole('status', { name: 'Loading video' })).toBeNull();
  expect(container.contains(preview)).toBe(false);
  expect(full.classList.contains('opacity-0')).toBe(false);

  fireEvent.waiting(full);
  expect(screen.getByRole('status', { name: 'Buffering video' }).textContent).toBe('');
  fireEvent.playing(full);
  expect(screen.queryByRole('status', { name: 'Buffering video' })).toBeNull();
});

it('repairs playback once on wake and cancels a queued repair on navigation', async () => {
  jest.useFakeTimers();
  const play = jest.mocked(HTMLMediaElement.prototype.play);
  const view = render(<MediaLarge
    photo={photo}
    showTitle={false}
    preloadFullVideoDownload={false}
    resolveOptimizedPlaybackUrl={false}
  />);
  try {
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Play video' })); });
    const full = view.container.querySelector<HTMLVideoElement>('video[controls]')!;
    Object.defineProperty(full, 'paused', { value: false });
    Object.defineProperty(full, 'readyState', { value: HTMLMediaElement.HAVE_FUTURE_DATA });
    fireEvent.playing(full);
    play.mockClear();

    act(() => {
      window.dispatchEvent(new Event('pageshow'));
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('resume'));
      document.dispatchEvent(new Event('visibilitychange'));
      jest.advanceTimersToNextFrame();
    });
    expect(play.mock.contexts.filter(video => video === full)).toHaveLength(1);

    const cancelFrame = jest.spyOn(window, 'cancelAnimationFrame');
    try {
      fireEvent(window, new Event('focus'));
      view.unmount();
      expect(cancelFrame).toHaveBeenCalled();
      act(() => jest.advanceTimersToNextFrame());
      expect(play.mock.contexts.filter(video => video === full)).toHaveLength(1);
    } finally {
      cancelFrame.mockRestore();
    }
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it('ignores an obsolete play rejection after retrying the same URL', async () => {
  jest.useFakeTimers();
  let rejectInitialPlay!: (error: Error) => void;
  const initialPlay = new Promise<void>((_, reject) => {
    rejectInitialPlay = reject;
  });
  const play = jest.mocked(HTMLMediaElement.prototype.play);
  const load = jest.mocked(HTMLMediaElement.prototype.load);
  load.mockClear();
  play.mockImplementationOnce(() => initialPlay);
  try {
    const { container } = render(<MediaLarge
      photo={photo}
      showTitle={false}
      preloadFullVideoDownload={false}
      resolveOptimizedPlaybackUrl={false}
    />);
    fireEvent.click(screen.getByRole('button', { name: 'Play video' }));

    const video = container.querySelector('video[controls]')!;
    let readyState: number = HTMLMediaElement.HAVE_NOTHING;
    Object.defineProperty(video, 'readyState', { get: () => readyState });
    Object.defineProperty(video, 'error', { value: { code: 2 } });
    fireEvent.error(video);
    expect(load).toHaveBeenCalledTimes(1);
    expect(video.getAttribute('src')).toBe('/source.mp4');
    expect(container.querySelector('video[controls]')).toBe(video);

    readyState = HTMLMediaElement.HAVE_CURRENT_DATA;
    await act(async () => {
      rejectInitialPlay(new DOMException('Replaced by load()', 'AbortError'));
    });
    expect(screen.queryByText(/press play in the video controls/i)).toBeNull();

    readyState = HTMLMediaElement.HAVE_NOTHING;
    act(() => { jest.advanceTimersByTime(15_000); });
    expect(screen.getByRole('button', { name: 'Retry video' })).toBeTruthy();
  } finally {
    jest.useRealTimers();
  }
});

it('retries a decoder failure without the startup preview before offering Retry video', async () => {
  const play = jest.mocked(HTMLMediaElement.prototype.play);
  const { container } = renderWithDecodedPreview();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Play video' })); });
  const main = container.querySelector<HTMLVideoElement>('video[controls]')!;
  expect(container.querySelector('video[src="/preview.mp4"]')).not.toBeNull();

  play.mockClear();
  Object.defineProperty(main, 'error', { value: { code: 3 } });
  await act(async () => { fireEvent.error(main); });
  expect(container.querySelector('video[src="/preview.mp4"]')).toBeNull();
  expect(container.querySelector('video[controls]')).toBe(main);
  expect(main.getAttribute('src')).toBe('/source.mp4');
  expect(play.mock.instances).toContain(main);
  expect(screen.queryByRole('button', { name: 'Retry video' })).toBeNull();
});

it('starts the main video immediately without mounting a cold preview', async () => {
  const play = jest.mocked(HTMLMediaElement.prototype.play);
  play.mockClear();
  const { container } = render(<MediaLarge
    photo={{ ...photo, previewUrl: '/preview.mp4' }}
    showTitle={false}
    preloadFullVideoDownload={false}
  />);
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Play video' })); });
  expect(container.querySelector('video[src="/preview.mp4"]')).toBeNull();
  expect(play.mock.instances).toContain(container.querySelector('video[controls]'));
});

it.each([2, 4])('re-signs a Drive video after iPhone media error %i', async errorCode => {
  const drivePhoto = {
    ...photo,
    url: 'https://drive.example/storage/library/video.mp4',
  } as Media;
  const { container } = render(<MediaLarge
    photo={drivePhoto}
    showTitle={false}
    preloadFullVideoDownload={false}
    resolveOptimizedPlaybackUrl={false}
  />);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Play video' }));
  });
  const video = container.querySelector('video[controls]')!;
  Object.defineProperty(video, 'error', { value: { code: errorCode } });
  fireEvent.error(video);
  const firstRetrySource = video.getAttribute('src');
  expect(firstRetrySource).toContain('refresh=');
  fireEvent.error(video);
  expect(screen.getByRole('button', { name: 'Retry video' })).toBeTruthy();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Retry video' }));
  });
  const manualRetrySource = container.querySelector('video[controls]')?.getAttribute('src');
  expect(manualRetrySource).toContain('refresh=');
  expect(manualRetrySource).not.toBe(firstRetrySource);
});

it('switches directly to a verified alternate after a format error', async () => {
  const signedAlternate = 'https://storage.example/signed-stream';
  let resolveAlternate!: (response: Response) => void;
  const pendingAlternate = new Promise<Response>(resolve => { resolveAlternate = resolve; });
  const fetchDownload = jest.spyOn(global, 'fetch').mockImplementation(async input =>
    String(input).includes('verify=1')
      ? pendingAlternate
      : new Response(null, {
        status: 204,
        headers: {
          'x-media-signed-download': 'https://storage.example/signed-original',
          'x-media-signed-download-expires-at': String(Date.now() + 60_000),
        },
      }),
  );
  try {
    const view = render(<MediaLarge
      photo={{ ...photo, url: 'https://drive.example/storage/library/video.mp4' }}
      priority
      showTitle={false}
    />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Play video' })); });
    const video = view.container.querySelector('video[controls]')!;
    expect(video.getAttribute('src')).not.toBe(signedAlternate);
    await act(async () => {
      resolveAlternate(new Response(null, {
        status: 204,
        headers: {
          'x-media-signed-download': signedAlternate,
          'x-media-signed-download-expires-at': String(Date.now() + 60_000),
        },
      }));
    });

    let errorCode = 4;
    Object.defineProperty(video, 'error', { get: () => ({ code: errorCode }) });
    fireEvent.error(video);
    expect(video.getAttribute('src')).toBe(signedAlternate);
    errorCode = 2;
    fireEvent.error(video);
    expect(video.getAttribute('src')).toContain('refresh=');
  } finally {
    fetchDownload.mockRestore();
  }
});

it('warms a nearby original and checks the compatibility file on playback intent', async () => {
  const bounds = jest.spyOn(Element.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(10, 10, 320, 180));
  const fetchDownload = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
    const verifiesObject = String(input).includes('verify=1');
    return {
      ok: !verifiesObject,
      status: verifiesObject ? 404 : 204,
      headers: new Headers({
        'x-media-signed-download': 'https://storage.example/signed',
        'x-media-signed-download-expires-at': String(Date.now() + 60_000),
      }),
    } as Response;
  });
  try {
    await act(async () => {
      render(<MediaLarge
        photo={{ ...photo, url: 'https://drive.example/storage/library/video.mp4' }}
        showTitle={false}
      />);
    });
    expect(fetchDownload).toHaveBeenCalledTimes(1);
    expect(fetchDownload.mock.calls[0][0]).toContain('video.mp4');
    expect(fetchDownload.mock.calls[0][0]).not.toContain('verify=1');
    expect(fetchDownload.mock.calls[0][1]).toMatchObject({ method: 'HEAD', priority: 'low' });
    await act(async () => {
      fireEvent(screen.getByRole('button', { name: 'Play video' }), Object.assign(
        new Event('pointerdown', { bubbles: true }), { pointerType: 'mouse' },
      ));
    });
    expect(fetchDownload).toHaveBeenCalledTimes(2);
    expect(fetchDownload.mock.calls[1][0]).toContain('video-stream.mp4');
    expect(fetchDownload.mock.calls[1][0]).toContain('verify=1');
    expect(fetchDownload.mock.calls[1][1]).toMatchObject({ method: 'HEAD', priority: 'auto' });
  } finally {
    fetchDownload.mockRestore();
    bounds.mockRestore();
  }
});

it('skips video warmups during a touch scroll and starts playback on a confirmed tap', async () => {
  const fetchDownload = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));
  const play = jest.mocked(HTMLMediaElement.prototype.play);
  play.mockClear();
  try {
    const view = render(<MediaLarge
      photo={{ ...photo, url: 'https://drive.example/storage/library/video.mp4' }}
      preloadFullVideoDownload={false}
      showTitle={false}
    />);
    const playButton = screen.getByRole('button', { name: 'Play video' });
    for (const type of ['pointerover', 'pointerdown', 'pointercancel']) {
      fireEvent(playButton, Object.assign(new Event(type, { bubbles: true }), { pointerType: 'touch' }));
    }
    expect(fetchDownload).not.toHaveBeenCalled();
    expect(play).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(playButton);
      const video = view.container.querySelector('video[controls]');
      expect(video?.getAttribute('src')).toContain('video.mp4');
      expect(play.mock.contexts).toContain(video);
    });
    const warmups = fetchDownload.mock.calls.filter(([, options]) => options?.method === 'HEAD');
    expect(warmups).toHaveLength(1);
    const [warmup] = warmups;
    const warmupOrder = fetchDownload.mock.invocationCallOrder[fetchDownload.mock.calls.indexOf(warmup)];
    expect(play.mock.invocationCallOrder[0]).toBeLessThan(warmupOrder);
    expect(warmup[0]).toContain('video-stream.mp4');
    expect(warmup[1]).toMatchObject({ priority: 'low' });
  } finally {
    fetchDownload.mockRestore();
  }
});

it('cancels outgoing signing and compatibility warmups when detail navigation starts', () => {
  jest.useFakeTimers();
  const signals: AbortSignal[] = [];
  const fetchDownload = jest.spyOn(global, 'fetch').mockImplementation((_url, init) => {
    const signal = init?.signal;
    if (signal) { signals.push(signal); }
    return new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  });
  const renderVideo = (name: string) => <MediaLarge
    photo={{ ...photo, id: name, url: `https://drive.example/storage/library/${name}.mp4` }}
    priority
    broadcastDetailVideoPlayback
    showTitle={false}
  />;
  const view = render(renderVideo('first'));
  try {
    expect(signals.map(signal => signal.aborted)).toEqual([false]);
    expect(fetchDownload.mock.calls.map(([, options]) => options?.priority)).toEqual(['auto']);
    act(() => announceDetailNavigationStart('next'));
    act(() => { jest.advanceTimersByTime(400); });
    expect(signals.map(signal => signal.aborted)).toEqual([true]);
    view.rerender(renderVideo('second'));
    expect(signals.map(signal => signal.aborted)).toEqual([true, false]);
    act(() => { jest.advanceTimersByTime(399); });
    expect(signals.map(signal => signal.aborted)).toEqual([true, false]);
    act(() => { jest.advanceTimersByTime(1); });
    expect(signals.map(signal => signal.aborted)).toEqual([true, false, false]);
    expect(fetchDownload.mock.calls.map(([, options]) => options?.priority)).toEqual(['auto', 'auto', 'low']);
    view.unmount();
    expect(signals.map(signal => signal.aborted)).toEqual([true, true, true]);
  } finally {
    view.unmount();
    fetchDownload.mockRestore();
    jest.useRealTimers();
  }
});

it('gives detail startup priority over signing the alternate encoding until playback starts', async () => {
  jest.useFakeTimers();
  const alternateSignals: AbortSignal[] = [];
  const fetchDownload = jest.spyOn(global, 'fetch').mockImplementation((url, init) => {
    const signal = init?.signal;
    if (!String(url).includes('verify=1') || !signal) { return Promise.resolve(new Response(null, { status: 404 })); }
    alternateSignals.push(signal);
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  });
  const view = render(<MediaLarge
    photo={{ ...photo, url: 'https://drive.example/storage/library/startup-priority.mp4' }}
    priority broadcastDetailVideoPlayback showTitle={false}
  />);
  try {
    await act(async () => { jest.advanceTimersByTime(400); });
    expect(alternateSignals.map(signal => signal.aborted)).toEqual([false]);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Play video' })); });
    expect(alternateSignals.map(signal => signal.aborted)).toEqual([true]);

    const player = view.container.querySelector('video[controls]')!;
    expect(player.getAttribute('src')).toContain('startup-priority.mp4');
    fireEvent.playing(player);
    expect(alternateSignals.map(signal => signal.aborted)).toEqual([true, false]);
  } finally {
    view.unmount();
    fetchDownload.mockRestore();
    jest.useRealTimers();
  }
});

it.each([false, true])('cancels in-flight playback URL renewal when leaving the video (detail: %s)', async detail => {
  jest.useFakeTimers();
  const preparedUrl = 'https://storage.example/signed-original';
  const renewalSignals: AbortSignal[] = [];
  let servedPreparedUrl = false;
  const fetchDownload = jest.spyOn(global, 'fetch')
    .mockImplementation(async (input, options) => {
      if (options?.method !== 'HEAD' || String(input).includes('verify=1')) {
        return new Response(null, { status: 404 });
      }
      if (!servedPreparedUrl) {
        servedPreparedUrl = true;
        return new Response(null, {
          status: 204,
          headers: {
            'x-media-signed-download': preparedUrl,
            'x-media-signed-download-expires-at': String(Date.now() + 60_000),
          },
        });
      }
      const signal = options?.signal;
      if (signal) { renewalSignals.push(signal); }
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    });
  try {
    const view = render(<MediaLarge
      photo={{ ...photo, url: 'https://drive.example/storage/library/video.mp4' }}
      priority
      broadcastDetailVideoPlayback={detail}
      showTitle={false}
      resolveOptimizedPlaybackUrl={false}
    />);
    await act(async () => {});
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Play video' })); });
    expect(view.container.querySelector('video[controls]')?.getAttribute('src')).toBe(preparedUrl);
    await act(async () => { jest.advanceTimersByTime(1_000); });
    expect(renewalSignals.map(signal => signal.aborted)).toEqual([false]);

    if (detail) {
      await act(async () => { announceDetailNavigationStart('next'); });
      expect(renewalSignals.map(signal => signal.aborted)).toEqual([true]);
      expect(view.container.querySelector('video[controls]')?.getAttribute('src')).toBe(preparedUrl);
      await act(async () => { jest.advanceTimersByTime(DETAIL_NAVIGATION_GRACE_MS - 1); });
      expect(renewalSignals).toHaveLength(1);
      await act(async () => { jest.advanceTimersByTime(1); });
      expect(renewalSignals.map(signal => signal.aborted)).toEqual([true, false]);
    }
    view.unmount();
    expect(renewalSignals.map(signal => signal.aborted)).toEqual(detail ? [true, true] : [true]);
  } finally {
    fetchDownload.mockRestore();
    jest.useRealTimers();
  }
});

it.each([false, true])('restores a renewed video position and preserves paused state (%s)', async paused => {
  jest.useFakeTimers();
  const original = 'https://storage.example/initial-playback';
  const renewed = 'https://storage.example/renewed-playback';
  let signingCalls = 0;
  const fetchDownload = jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
    if (options?.method !== 'HEAD' || String(url).includes('verify=1')) {
      return new Response(null, { status: 404 });
    }
    signingCalls++;
    return new Response(null, { status: 204, headers: {
      'x-media-signed-download': signingCalls === 1 ? original : renewed,
      'x-media-signed-download-expires-at': String(Date.now() + (signingCalls === 1 ? 60_000 : 120_000)),
    } });
  });
  try {
    const view = render(<MediaLarge
      photo={{ ...photo, url: 'https://drive.example/storage/library/video.mp4' }}
      priority showTitle={false} resolveOptimizedPlaybackUrl={false}
    />);
    await act(async () => {});
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Play video' })); });
    const player = view.container.querySelector<HTMLVideoElement>('video[controls]')!;
    expect(player.getAttribute('src')).toBe(original);
    player.currentTime = 35;
    Object.defineProperty(player, 'paused', { value: paused });
    await act(async () => { jest.advanceTimersByTime(1_000); });
    expect(player.getAttribute('src')).toBe(renewed);

    const play = jest.fn().mockResolvedValue(undefined);
    player.play = play;
    player.currentTime = 0;
    fireEvent.loadedMetadata(player);
    expect(player.currentTime).toBe(35);
    expect(play).toHaveBeenCalledTimes(paused ? 0 : 1);
    player.currentTime = 42;
    fireEvent.loadedMetadata(player);
    expect(player.currentTime).toBe(42);
    view.unmount();
  } finally {
    fetchDownload.mockRestore();
    jest.useRealTimers();
  }
});

it('warms the compatibility file first when the browser cannot play Matroska', () => {
  jest.useFakeTimers();
  const capability = jest.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('');
  const fetchDownload = jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: false, status: 404, headers: new Headers(),
  } as Response);
  const view = render(<MediaLarge
    photo={{ ...photo, url: 'https://drive.example/storage/library/video.mkv' }}
    priority
    broadcastDetailVideoPlayback
    showTitle={false}
  />);
  try {
    const warmups = () => fetchDownload.mock.calls.map(([url, options]) => ({
      verifies: String(url).includes('verify=1'),
      priority: options?.priority,
    }));
    expect(warmups()).toEqual([{ verifies: true, priority: 'auto' }]);
    fireEvent(screen.getByRole('button', { name: 'Play video' }), Object.assign(
      new Event('pointerdown', { bubbles: true }), { pointerType: 'mouse' },
    ));
    act(() => { jest.advanceTimersByTime(399); });
    expect(warmups()).toHaveLength(1);
    act(() => { jest.advanceTimersByTime(1); });
    expect(warmups()).toEqual([
      { verifies: true, priority: 'auto' }, { verifies: false, priority: 'low' },
    ]);
  } finally {
    view.unmount();
    capability.mockRestore();
    fetchDownload.mockRestore();
    jest.useRealTimers();
  }
});

it('allows a late detail poster to warm playback after a stalled navigation', async () => {
  jest.useFakeTimers();
  const fetchDownload = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));
  const view = render(<MediaLarge
    photo={{
      ...photo,
      url: 'https://drive.example/storage/library/stalled-nav.mp4',
      posterUrl: '/media/stalled-nav-poster.jpg',
    }}
    priority
    broadcastDetailVideoPlayback
    showTitle={false}
  />);
  try {
    expect(fetchDownload).toHaveBeenCalledTimes(1);
    act(() => announceDetailNavigationStart('next'));
    expect(fetchDownload.mock.calls[0][1]?.signal?.aborted).toBe(true);
    act(() => { jest.advanceTimersByTime(DETAIL_NAVIGATION_GRACE_MS - 1); });
    expect(fetchDownload).toHaveBeenCalledTimes(1);
    act(() => { jest.advanceTimersByTime(1); });
    await act(async () => { fireEvent.load(view.container.querySelector('img')!); });
    expect(fetchDownload).toHaveBeenCalledTimes(2);
    expect(fetchDownload.mock.calls[1][1]).toMatchObject({ method: 'HEAD', priority: 'auto' });
  } finally {
    view.unmount();
    fetchDownload.mockRestore();
    jest.useRealTimers();
  }
});

it('mounts a priority feed preview only while its card is visible', () => {
  let setVisibility: ((visible: boolean) => void) | undefined;
  class TestIntersectionObserver {
    constructor(private callback: IntersectionObserverCallback,
      private options?: IntersectionObserverInit) {}

    observe(target: Element) {
      if (this.options?.rootMargin !== '0px') { return; }
      setVisibility = visible => this.callback([{
        target,
        isIntersecting: visible,
        intersectionRatio: visible ? 1 : 0,
      } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
    }

    unobserve() {}
    disconnect() {}
  }
  const previousObserver = Object.getOwnPropertyDescriptor(window, 'IntersectionObserver');
  const previousMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  Object.defineProperty(window, 'IntersectionObserver', {
    configurable: true, value: TestIntersectionObserver,
  });
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => Object.assign(new EventTarget(), { matches: false }),
  });
  jest.useFakeTimers();
  mockVideoPreviewMode = 'smart';
  try {
    const view = render(<MediaLarge
      photo={{ ...photo, previewUrl: '/preview.mp4' }}
      priority
      showTitle={false}
      preloadFullVideoDownload={false}
    />);
    const preview = () => view.container.querySelector('video[src="/preview.mp4"]');
    expect(preview()).toBeNull();

    expect(setVisibility).toBeDefined();
    act(() => setVisibility!(true));
    expect(preview()?.hasAttribute('autoplay')).toBe(true);

    act(() => setVisibility!(false));
    expect(preview()?.hasAttribute('autoplay')).toBe(false);
    act(() => { jest.advanceTimersByTime(20); });
    expect(preview()).toBeNull();
    view.unmount();
  } finally {
    mockVideoPreviewMode = 'off';
    jest.useRealTimers();
    if (previousObserver) {
      Object.defineProperty(window, 'IntersectionObserver', previousObserver);
    } else { Reflect.deleteProperty(window, 'IntersectionObserver'); }
    if (previousMatchMedia) {
      Object.defineProperty(window, 'matchMedia', previousMatchMedia);
    } else { Reflect.deleteProperty(window, 'matchMedia'); }
  }
});

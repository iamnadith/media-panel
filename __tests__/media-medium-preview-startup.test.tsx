import { act, fireEvent, render } from '@testing-library/react';
import type { ReactNode, Ref, ReactEventHandler, PointerEventHandler } from 'react';
import MediaMedium from '@/media/MediaMedium';
import type { Media } from '@/media';
import type useMediaPreload from '@/media/useMediaPreload';
import { announceDetailNavigationStart } from '@/media/detail-navigation-status';

const mockPrefetch = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch: mockPrefetch }),
}));
jest.mock('../src/app/path', () => ({ pathForMedia: () => '/video' }));
jest.mock('../src/media/sort/path', () => ({ getFeedSortByFromPath: () => undefined }));
jest.mock('../src/media', () => ({
  altTextForMedia: () => 'Video poster',
  doesMediaNeedBlurCompatibility: () => false,
  getMediaAspectRatio: () => 1,
  getMediaPosterUrl: (photo: Media) => photo.posterUrl ?? '/poster.jpg',
  getMediaPreviewUrl: () => '/preview.mp4',
  isVideoMedia: (photo: Media) => photo.mediaType !== 'photo',
}));
jest.mock('../src/media/media-poster-delivery', () => ({
  isGeneratedDrivePoster: (src: string) => src.startsWith('https://drive.example/'),
}));
jest.mock('../src/components/image/ImageMedium', () => function ImageMedium({
  ref, src, loading, fetchPriority, unoptimized, onImageReady, onError, placeholderOnly, blurDataURL,
}: {
  ref: Ref<HTMLImageElement>
  src: string
  loading: 'lazy' | 'eager'
  fetchPriority: 'auto' | 'high' | 'low'
  unoptimized: boolean
  onImageReady: () => void
  onError: ReactEventHandler<HTMLImageElement>
  placeholderOnly?: boolean
  blurDataURL?: string
}) {
  return placeholderOnly ? <img src={blurDataURL} alt="Placeholder" /> :
    <img ref={ref} src={src} loading={loading} fetchPriority={fetchPriority}
      data-unoptimized={unoptimized} onLoad={onImageReady} onError={onError} alt="Poster" />;
});
jest.mock('../src/components/LinkWithStatus', () => ({
  __esModule: true,
  default: ({ children, ref, onNavigate, trackLoadingStatus, onPointerEnter, onPointerLeave }: {
    children: (props: { isLoading: boolean }) => ReactNode
    ref: Ref<HTMLAnchorElement>
    onNavigate?: () => void
    trackLoadingStatus?: boolean
    onPointerEnter?: PointerEventHandler<HTMLAnchorElement>
    onPointerLeave?: PointerEventHandler<HTMLAnchorElement>
  }) => <a href="#video" ref={ref} data-track-status={trackLoadingStatus}
    onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave} onClick={event => {
    event.preventDefault();
    onNavigate?.();
  }}>{children({ isLoading: false })}</a>,
}));
const mockPreload = jest.fn((_options: Parameters<typeof useMediaPreload>[0]) =>
  ({ shouldLoad: true, isInRange: true, isVisible: false }));
jest.mock('../src/media/useMediaPreload', () => (options: Parameters<typeof useMediaPreload>[0]) =>
  mockPreload(options));
jest.mock('../src/media/useMediaScrollRestoration', () => ({ rememberMediaScrollPosition: jest.fn() }));
jest.mock('../src/media/color/MediaColors', () => () => null);

it('abandons a related-card hover prefetch when detail navigation starts', () => {
  jest.useFakeTimers();
  mockPrefetch.mockClear();
  const view = render(<MediaMedium photo={{ id: 'related' } as Media} enableVideoPreview={false} />);
  const link = view.getByRole('link');
  const pointer = (type: 'pointerover' | 'pointerout') => fireEvent(link, Object.assign(
    new Event(type, { bubbles: true }), { pointerType: 'mouse' },
  ));
  try {
    pointer('pointerover');
    act(() => { jest.advanceTimersByTime(80); });
    announceDetailNavigationStart('next');
    act(() => { jest.advanceTimersByTime(120); });
    expect(mockPrefetch).not.toHaveBeenCalled();

    pointer('pointerout');
    pointer('pointerover');
    act(() => { jest.advanceTimersByTime(120); });
    expect(mockPrefetch).toHaveBeenCalledTimes(1);
    expect(mockPrefetch).toHaveBeenCalledWith('/video');
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it('waits for scrolling to stop before prefetching the card under a stationary pointer', () => {
  jest.useFakeTimers();
  mockPrefetch.mockClear();
  const view = render(<MediaMedium photo={{ id: 'hovered' } as Media} enableVideoPreview={false} />);
  try {
    fireEvent(view.getByRole('link'), Object.assign(
      new Event('pointerover', { bubbles: true }), { pointerType: 'mouse' },
    ));
    for (let frame = 0; frame < 6; frame++) {
      act(() => { jest.advanceTimersByTime(80); });
      fireEvent.scroll(window);
    }
    expect(mockPrefetch).not.toHaveBeenCalled();
    act(() => { jest.advanceTimersByTime(120); });
    expect(mockPrefetch).toHaveBeenCalledTimes(1);
    expect(mockPrefetch).toHaveBeenCalledWith('/video');
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it.each(['photo', 'video'] as const)('keeps early Grid %s requests controlled by their image elements', mediaType => {
  jest.useFakeTimers();
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(10, window.innerHeight + 40, 160, 90));
  const view = render(<MediaMedium
    photo={{ id: 'early-grid-card', mediaType, posterUrl: '/early.jpg', url: '/early.jpg' } as Media}
    initiallyLoadPreviewImage
    prioritizePoster
    pacePosterRequests
    enableVideoPreview={false}
  />);
  try {
    const poster = view.getByAltText('Poster');
    expect(poster.getAttribute('loading')).toBe('lazy');

    bounds.mockReturnValue(new DOMRect(10, 10, 160, 90));
    fireEvent.scroll(window);
    act(() => jest.advanceTimersToNextFrame());
    expect(view.getByAltText('Poster')).toBe(poster);
    expect(poster.getAttribute('loading')).toBe('eager');
    expect(poster.getAttribute('fetchpriority')).toBe('high');
  } finally {
    view.unmount();
    bounds.mockRestore();
    jest.useRealTimers();
  }
});

it('shows an inline video poster while queued and promotes its sharp source on visibility', () => {
  jest.useFakeTimers();
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(10, window.innerHeight + 100, 160, 90));
  const posterUrl = 'https://drive.example/storage/media/related-poster.jpg';
  const blurData = 'data:image/webp;base64,cG9zdGVy';
  const photo = { id: 'queued-related', posterUrl, blurData } as Media;
  const tile = (selected = false) => <MediaMedium
    photo={photo} pacePosterRequests selected={selected} enableVideoPreview={false}
  />;
  mockPreload.mockReturnValue({ shouldLoad: false, isInRange: false, isVisible: false });
  const view = render(tile());
  try {
    expect(view.getByRole('img').getAttribute('src')).toBe(blurData);
    expect(view.container.querySelector(`img[src="${posterUrl}"]`)).toBeNull();

    bounds.mockReturnValue(new DOMRect(10, 10, 160, 90));
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: true });
    view.rerender(tile(true));
    const poster = view.getByRole('img');
    expect(poster.getAttribute('src')).toBe(posterUrl);
    expect(poster.getAttribute('fetchpriority')).toBe('high');
    expect(poster.getAttribute('loading')).toBe('eager');
  } finally {
    view.unmount();
    bounds.mockRestore();
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
    jest.useRealTimers();
  }
});

it('reuses a recently loaded Drive poster across cards without warming cold posters', () => {
  jest.useFakeTimers();
  const posterUrl = 'https://drive.example/storage/media/reused-poster.jpg';
  const coldUrl = 'https://drive.example/storage/media/cold-poster.jpg';
  const card = (id: string, url: string, eager = false) => <MediaMedium
    key={id}
    photo={{ id, posterUrl: url } as Media}
    pacePosterRequests
    initiallyLoadPreviewImage={eager}
    enableVideoPreview={false}
  />;
  const view = render(card('previous-page', posterUrl, true));
  try {
    fireEvent.load(view.getByRole('img'));
    view.rerender(<>{card('overlap', posterUrl)}{card('cold', coldUrl)}</>);
    const reused = view.getByRole('img');
    expect(reused.getAttribute('src')).toBe(posterUrl);
    expect(reused.getAttribute('loading')).toBe('lazy');
    expect(reused.getAttribute('fetchpriority')).toBe('low');
    expect(view.container.querySelector(`img[src="${coldUrl}"]`)).toBeNull();

    fireEvent.error(reused);
    view.rerender(card('after-failure', posterUrl));
    expect(view.queryByRole('img')).toBeNull();
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

it('reuses a successful Drive recovery URL and falls back to the original if it stops working', () => {
  const posterUrl = 'https://drive.example/storage/media/reusable-recovery-poster.jpg';
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(10, 10, 160, 90));
  mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: true });
  const card = (id: string) => <MediaMedium
    key={id} photo={{ id, posterUrl } as Media} enableVideoPreview={false} pacePosterRequests
  />;
  const view = render(card('before-navigation'));
  try {
    fireEvent.error(view.getByRole('img'));
    const recoveredUrl = view.getByRole('img').getAttribute('src');
    expect(recoveredUrl).toContain('posterRetry=');
    fireEvent.load(view.getByRole('img'));

    view.rerender(card('after-navigation'));
    expect(view.getByRole('img').getAttribute('src')).toBe(recoveredUrl);
    expect(view.getByRole('img').dataset.unoptimized).toBe('true');
    fireEvent.error(view.getByRole('img'));
    expect(view.getByRole('img').getAttribute('src')).toBe(posterUrl);

    view.rerender(card('after-failure'));
    expect(view.getByRole('img').getAttribute('src')).toBe(posterUrl);
  } finally {
    view.unmount();
    bounds.mockRestore();
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
  }
});

it('shares the background budget across storage and optimized posters and prioritizes the viewport', () => {
  jest.useFakeTimers();
  let firstVisible = false;
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      const id = Number(this.dataset.position ?? this.parentElement?.dataset.position ?? 0);
      const top = firstVisible && id === 0 ? 20 : window.innerHeight + (9 - id) * 80;
      return new DOMRect(0, top, 100, 60);
    });
  const photos = Array.from({ length: 9 }, (_, index) => ({
    id: String(index),
    mediaType: index % 3 === 0 ? 'photo' : 'video',
    url: `/photo-${index}.jpg`,
    posterUrl: index % 3 === 1
      ? `/optimized-${index}-poster.jpg`
      : `https://drive.example/storage/media/${index}-poster.jpg`,
  }) as Media);
  const grid = (showFirst = false, omitSecond = false) => photos
    .filter(photo => !omitSecond || photo.id !== '1')
    .map(photo =>
      <div key={photo.id} data-position={photo.id}>
        <MediaMedium
          photo={photo}
          deferOffscreenMedia
          enableVideoPreview={false}
          selected={showFirst && photo.id === '0'}
        />
      </div>,
    );
  const view = render(grid());
  const posterIds = () => Array.from(view.container.querySelectorAll('img[src]'), img =>
    Number(img.closest<HTMLElement>('[data-position]')?.dataset.position),
  );
  try {
    act(() => { jest.advanceTimersByTime(20); });
    expect(posterIds()).toEqual([5, 6, 7, 8]);

    mockPreload.mockImplementation(({ ref }) => ({
      shouldLoad: true, isInRange: true, isVisible: ref.current?.parentElement?.dataset.position === '0',
    }));
    firstVisible = true;
    view.rerender(grid(true, true));
    expect(posterIds()).toEqual([0]);
    expect(view.container.querySelector('[data-position="0"] img')?.getAttribute('fetchpriority'))
      .toBe('high');
    act(() => { jest.advanceTimersByTime(260); });
    expect(posterIds()).toEqual([0]);
    fireEvent.load(view.container.querySelector('[data-position="0"] img')!);
    act(() => { jest.advanceTimersByTime(20); });
    expect(posterIds()).toEqual([0, 5, 6, 7, 8]);
    fireEvent.load(view.container.querySelector('[data-position="5"] img')!);
    act(() => { jest.advanceTimersByTime(270); });
    expect(posterIds()).toEqual([0, 4, 5, 6, 7, 8]);
  } finally {
    view.unmount();
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
    bounds.mockRestore();
    jest.useRealTimers();
  }
});

it.each([false, true])('raises the priority of a pending poster after fast scrolling (frame already queued: %s)', alreadyQueued => {
  jest.useFakeTimers();
  let top = window.innerHeight + 100;
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(() => new DOMRect(0, top, 100, 60));
  const scrollY = jest.replaceProperty(window, 'scrollY', 0);
  const photo = { id: 'already-requested', posterUrl: '/queued-poster.jpg' } as Media;
  const second = { id: 'newly-queued', posterUrl: '/next-poster.jpg' } as Media;
  const cards = (includeSecond: boolean) => <>
    <MediaMedium photo={photo} deferOffscreenMedia enableVideoPreview={false} />
    {includeSecond && <MediaMedium photo={second} deferOffscreenMedia enableVideoPreview={false} />}
  </>;
  const view = render(cards(false));
  try {
    act(() => { jest.advanceTimersByTime(20); });
    const poster = view.container.querySelector('img')!;
    expect(poster.getAttribute('fetchpriority')).toBe('low');

    // The native viewport observer hasn't delivered its change yet.
    top = 100;
    if (alreadyQueued) { view.rerender(cards(true)); }
    scrollY.replaceValue(1200);
    fireEvent.scroll(window);
    act(() => { jest.advanceTimersByTime(20); });

    expect(view.container.querySelector('img')).toBe(poster);
    expect(poster.getAttribute('fetchpriority')).toBe('high');
  } finally {
    view.unmount();
    bounds.mockRestore();
    scrollY.restore();
    jest.useRealTimers();
  }
});

it('mounts the visible poster in a newly activated band before either observer reports it', () => {
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return new DOMRect(0, this.parentElement?.dataset.location === 'visible'
        ? 80 : window.innerHeight + 100, 100, 60);
    });
  mockPreload.mockReturnValue({ shouldLoad: false, isInRange: false, isVisible: false });
  const photo = (id: string) => ({ id, mediaType: 'photo', url: `/${id}.jpg` } as Media);
  const view = render(<>
    <div data-location="visible">
      <MediaMedium photo={photo('on-screen')} deferOffscreenMedia enableVideoPreview={false} />
    </div>
    <div data-location="ahead">
      <MediaMedium photo={photo('ahead')} deferOffscreenMedia enableVideoPreview={false} />
    </div>
  </>);
  try {
    const poster = view.getByAltText('Poster');
    expect(poster.getAttribute('src')).toBe('/on-screen.jpg');
    expect(poster.getAttribute('fetchpriority')).toBe('high');
    expect(poster.getAttribute('loading')).toBe('eager');
    expect(view.container.querySelector('img[src="/ahead.jpg"]')).toBeNull();
  } finally {
    view.unmount();
    bounds.mockRestore();
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
  }
});

it.each(['photo', 'video'] as const)('starts a fresh poster lifecycle when a %s source changes', mediaType => {
  const tile = (url: string) => <MediaMedium
    photo={{ id: 'updated-card', mediaType, url, posterUrl: url } as Media}
    enableVideoPreview={false}
  />;
  const view = render(tile('/original.jpg'));
  const link = view.container.querySelector('a');
  const original = view.getByAltText('Poster');
  fireEvent.load(original);

  view.rerender(tile('/replacement.jpg'));
  expect(view.container.querySelector('a')).toBe(link);
  const replacement = view.getByAltText('Poster');
  expect(replacement).not.toBe(original);
  expect(replacement.getAttribute('src')).toBe('/replacement.jpg');
  view.rerender(tile('/replacement.jpg'));
  expect(view.getByAltText('Poster')).toBe(replacement);
});

it.each([false, true])('only waits for a poster for offscreen preview warm-up (visible: %s)', visible => {
  jest.useFakeTimers();
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(10, visible ? 10 : window.innerHeight + 40, 160, 90));
  const view = render(<MediaMedium
    photo={{ id: 'related', posterUrl: '/related-poster.jpg' } as Media}
    initiallyLoadPreviewImage
    preloadVideoPreview
    preloadVideoAfterPoster
    previewPreloadAheadPx={320}
    sequencePreviewStartup
    previewGroupId="related-preview"
  />);
  try {
    act(() => { jest.advanceTimersToNextFrame(); });
    const poster = view.container.querySelector('img')!;
    expect(poster.getAttribute('loading')).toBe('eager');
    expect(Boolean(view.container.querySelector('video'))).toBe(visible);
    fireEvent.load(poster);
    act(() => { jest.advanceTimersToNextFrame(); });
    expect(view.container.querySelector('video')).not.toBeNull();
  } finally {
    view.unmount();
    bounds.mockRestore();
    jest.useRealTimers();
  }
});

it('allows the next visible card to start when all five startup slots stall', () => {
  jest.useFakeTimers();
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(10, 10, 160, 90));
  const photos = Array.from({ length: 6 }, (_, index) => ({
    id: `queued-preview-${index}`, posterUrl: `/queued-${index}.jpg`,
  }) as Media);
  const view = render(<>{photos.map(photo => <div key={photo.id} data-card-id={photo.id}>
    <MediaMedium
      photo={photo}
      autoPreviewEnabled
      sequencePreviewStartup
      previewGroupId="stalled-startup-row"
    />
  </div>)}</>);
  const lastCard = () => view.container.querySelector('[data-card-id="queued-preview-5"]')!;
  try {
    act(() => { jest.advanceTimersByTime(20); });
    expect(view.container.querySelectorAll('video')).toHaveLength(5);
    expect(lastCard().querySelector('video')).toBeNull();
    for (const interval of [5_000, 5_000, 5_000, 4_000]) {
      view.container.querySelectorAll('video').forEach(video => fireEvent.progress(video));
      act(() => { jest.advanceTimersByTime(interval); });
    }
    expect(view.container.querySelectorAll('video')).toHaveLength(5);
    act(() => { jest.advanceTimersByTime(1_050); });
    act(() => { jest.advanceTimersToNextFrame(); });
    expect(lastCard().querySelector('video')).not.toBeNull();
    expect(view.container.querySelectorAll('video')).toHaveLength(1);
    expect(view.container.querySelector('[data-card-id="queued-preview-0"] img')).not.toBeNull();
  } finally {
    view.unmount();
    bounds.mockRestore();
    jest.useRealTimers();
  }
});

it('shows row feedback and starts muted playback before the first frame', () => {
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue({ top: 100, bottom: 200, left: 0, right: 100, width: 100, height: 100 } as DOMRect);
  const play = jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  const photo = { id: 'video' } as Media;
  const card = (selected: boolean) => <MediaMedium
    photo={photo}
    autoPreviewEnabled={selected}
    smartPreviewSelected={selected}
    previewStartupPriority={selected}
    previewGroupId="test-grid"
    sequencePreviewStartup
  />;
  try {
    const { container, rerender } = render(card(false));
    expect(container.querySelector('video')).toBeNull();
    expect(container.querySelector('[data-media-preview-selected]')).toBeNull();

    rerender(card(true));
    const video = container.querySelector('video')!;
    expect(container.querySelector('[data-media-preview-selected]')).not.toBeNull();
    expect(video.controls).toBe(false);
    expect(video.muted).toBe(true);
    expect(play).toHaveBeenCalled();
    expect(video.classList.contains('opacity-0')).toBe(true);

    fireEvent.loadedData(video);
    expect(video.classList.contains('opacity-0')).toBe(true);
    fireEvent.playing(video);
    expect(video.classList.contains('opacity-100')).toBe(true);
  } finally {
    bounds.mockRestore();
    play.mockRestore();
  }
});

it('waits until an offscreen failed poster becomes visible before retrying', () => {
  const posterUrl = 'https://drive.example/storage/media/offscreen-poster.jpg';
  const props = { photo: { id: 'offscreen-video', posterUrl } as Media, enableVideoPreview: false };
  const view = render(<MediaMedium {...props} />);
  try {
    const poster = view.container.querySelector('img')!;
    fireEvent.error(poster);
    expect(poster.getAttribute('src')).toBe(posterUrl);

    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: true });
    view.rerender(<MediaMedium {...props} selected />);
    expect(view.container.querySelector('img')?.getAttribute('src')).toContain('posterRetry=');
  } finally {
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
  }
});

it('cancels poster recovery after a successful load, including on reconnect', () => {
  jest.useFakeTimers();
  mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: true });
  try {
    const posterUrl = 'https://drive.example/storage/media/loaded-poster.jpg';
    const photo = { id: 'loaded-poster', posterUrl } as Media;
    const { container } = render(<MediaMedium photo={photo} enableVideoPreview={false} />);
    const poster = container.querySelector('img')!;
    fireEvent.load(poster);
    fireEvent(window, new Event('online'));
    act(() => { jest.advanceTimersByTime(15_000); });
    expect(container.querySelector('img')).toBe(poster);
    expect(poster.getAttribute('src')).toBe(posterUrl);
  } finally {
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
    jest.useRealTimers();
  }
});

it('waits for the tab to return before retrying an already failed visible poster', () => {
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
  try {
    const posterUrl = 'https://drive.example/storage/media/hidden-poster.jpg';
    const photo = { id: 'hidden-poster', posterUrl } as Media;
    const { container, rerender } = render(<MediaMedium photo={photo} enableVideoPreview={false} />);
    fireEvent.error(container.querySelector('img')!);
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: true });
    rerender(<MediaMedium photo={photo} enableVideoPreview={false} selected />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe(posterUrl);
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    expect(container.querySelector('img')?.getAttribute('src')).toContain('posterRetry=');
  } finally {
    hidden.mockRestore();
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
  }
});

it('keeps a deep card lightweight and can start a newly selected preview immediately', () => {
  mockPreload.mockReturnValue({ shouldLoad: false, isInRange: false, isVisible: false });
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(0, window.innerHeight + 100, 100, 100));
  const play = jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  const photo = { id: 'deep-video' } as Media;
  try {
    const { container, rerender } = render(<MediaMedium
      photo={photo} deferOffscreenMedia autoPreviewEnabled={false}
    />);
    const link = container.querySelector('a');
    expect(link?.childElementCount).toBe(0);
    expect(link?.dataset.trackStatus).toBe('false');
    expect(play).not.toHaveBeenCalled();

    bounds.mockReturnValue(new DOMRect(0, 100, 100, 100));
    rerender(<MediaMedium photo={photo} deferOffscreenMedia smartPreviewSelected />);
    expect(container.querySelector('a')).toBe(link);
    expect(link?.dataset.trackStatus).toBe('false');
    expect(container.querySelector('video')).not.toBeNull();
    expect(play).toHaveBeenCalled();
  } finally {
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
    bounds.mockRestore();
    play.mockRestore();
  }
});

it('tracks navigation for a cold card if it is activated before the observer runs', () => {
  mockPreload.mockReturnValue({ shouldLoad: false, isInRange: false, isVisible: false });
  try {
    const photo = { id: 'cold-link' } as Media;
    const { container } = render(<MediaMedium photo={photo} deferOffscreenMedia />);
    const link = container.querySelector('a')!;
    expect(link.dataset.trackStatus).toBe('false');
    fireEvent.click(link);
    expect(container.querySelector('a')).toBe(link);
    expect(link.dataset.trackStatus).toBe('true');
  } finally {
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
  }
});

it.each(['photo', 'video'] as const)('lets the browser load a related %s poster before it becomes visible', mediaType => {
  const photo = { id: 'related', mediaType, url: '/photo.jpg', posterUrl: '/poster.jpg' } as Media;
  const card = <MediaMedium photo={photo} nativeLazyPosters enableVideoPreview={false} />;
  mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
  const view = render(card);
  try {
    expect(mockPreload).toHaveBeenLastCalledWith(expect.objectContaining({
      trackPreloadRange: false,
      trackViewport: true,
    }));
    const image = view.getByRole('img');
    expect(image.getAttribute('loading')).toBe('lazy');
    expect(image.getAttribute('fetchpriority')).toBe('low');

    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: true });
    view.rerender(<MediaMedium photo={photo} nativeLazyPosters enableVideoPreview={false} selected />);
    expect(view.getByRole('img')).toBe(image);
    expect(image.getAttribute('loading')).toBe('eager');
    expect(image.getAttribute('fetchpriority')).toBe('high');
  } finally {
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
  }
});

it('promotes visible posters and retries a stalled Drive image with a fresh redirect', () => {
  jest.useFakeTimers();
  const posterUrl = 'https://drive.example/storage/media/video-poster.jpg';
  const photo = { id: 'visible-video', posterUrl } as Media;
  const props = { photo, enableVideoPreview: false };
  mockPreload.mockReturnValue({ shouldLoad: false, isInRange: false, isVisible: false });
  try {
    const view = render(<MediaMedium {...props} />);
    const image = () => view.container.querySelector('img')!;
    const originalImage = image();
    expect(image().getAttribute('loading')).toBe('lazy');
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
    view.rerender(<MediaMedium {...props} selected />);
    expect(image().getAttribute('loading')).toBe('eager');
    expect(image().getAttribute('fetchpriority')).toBe('low');
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: true });
    view.rerender(<MediaMedium {...props} />);
    expect(image().getAttribute('loading')).toBe('eager');
    expect(image().getAttribute('fetchpriority')).toBe('high');
    expect(image()).toBe(originalImage);

    act(() => { jest.advanceTimersByTime(15_000); });
    expect(image().getAttribute('src')).toContain('posterRetry=');
    expect(image().dataset.unoptimized).toBe('true');
    fireEvent.error(image());
    expect(image().getAttribute('src')).toBe(posterUrl);
    expect(image().dataset.unoptimized).toBe('false');

    fireEvent.error(image());
    expect(image()).toBeNull();
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
    view.rerender(<MediaMedium {...props} selected />);
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: true });
    view.rerender(<MediaMedium {...props} />);
    act(() => { jest.advanceTimersByTime(5_000); });
    expect(image().getAttribute('src')).toContain('posterRetry=');
    expect(image().dataset.unoptimized).toBe('true');
  } finally {
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
    jest.useRealTimers();
  }
});

it('keeps the original visible poster until an early probe loads and skips probing during main playback', () => {
  jest.useFakeTimers();
  mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: true });
  const probe = document.createElement('img');
  const createImage = jest.spyOn(window, 'Image').mockImplementation(() => probe);
  const posterUrl = 'https://drive.example/storage/media/early-recovery-poster.jpg';
  const photo = { id: 'early-recovery-poster', posterUrl } as Media;
  const view = render(<MediaMedium photo={photo} enableVideoPreview={false} pausePosterProbe />);
  try {
    const original = view.getByRole('img');
    act(() => { jest.advanceTimersByTime(5_000); });
    expect(createImage).not.toHaveBeenCalled();
    view.rerender(<MediaMedium photo={photo} enableVideoPreview={false} />);
    act(() => { jest.advanceTimersByTime(4_000); });
    expect(createImage).toHaveBeenCalledTimes(1);
    expect(view.getByRole('img')).toBe(original);
    const retryUrl = probe.src;
    expect(retryUrl).toContain('posterRetry=');
    fireEvent.load(probe);
    expect(view.getByRole('img').getAttribute('src')).toBe(retryUrl);
  } finally {
    view.unmount();
    createImage.mockRestore();
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
    jest.useRealTimers();
  }
});

it.each([false, true])('holds viewport priority until a Drive poster enters cooldown (stall: %s)', stalls => {
  jest.useFakeTimers();
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      const y = this.parentElement?.dataset.location === 'visible' ? 80 : window.innerHeight + 100;
      return new DOMRect(0, y, 140, 90);
    });
  const visibleUrl = 'https://drive.example/storage/media/visible-recovery-poster.jpg';
  const backgroundUrl = 'https://drive.example/storage/media/background-recovery-poster.jpg';
  const view = render(<>
    <div data-location="visible">
      <MediaMedium photo={{ id: 'visible-recovery', posterUrl: visibleUrl } as Media}
        pacePosterRequests enableVideoPreview={false} />
    </div>
    <div data-location="ahead">
      <MediaMedium photo={{ id: 'background-recovery', posterUrl: backgroundUrl } as Media}
        pacePosterRequests enableVideoPreview={false} />
    </div>
  </>);
  try {
    act(() => jest.advanceTimersToNextFrame());
    const visible = () => view.container.querySelector('[data-location="visible"] img')!;
    const background = () => view.container.querySelector('[data-location="ahead"] img');
    const failAttempt = () => {
      if (stalls) { act(() => jest.advanceTimersByTime(15_000)); }
      else { fireEvent.error(visible()); }
      act(() => jest.advanceTimersToNextFrame());
    };
    expect(visible().getAttribute('fetchpriority')).toBe('high');
    failAttempt();
    expect(visible().getAttribute('src')).toContain('posterRetry=');
    expect(visible().getAttribute('fetchpriority')).toBe('high');
    expect(background()).toBeNull();
    failAttempt();
    expect(visible().getAttribute('src')).toBe(visibleUrl);
    expect(visible().getAttribute('fetchpriority')).toBe('high');
    expect(background()).toBeNull();
    failAttempt();
    expect(visible()).toBeNull();
    expect(background()?.getAttribute('src')).toBe(backgroundUrl);
  } finally {
    view.unmount();
    bounds.mockRestore();
    jest.useRealTimers();
  }
});

it('cancels poster recovery during navigation and retries if the page stays mounted', () => {
  jest.useFakeTimers();
  mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: true });
  const probe = document.createElement('img');
  const createImage = jest.spyOn(window, 'Image').mockImplementation(() => probe);
  const posterUrl = 'https://drive.example/storage/media/navigation-poster.jpg';
  const photo = { id: 'navigation-poster', posterUrl } as Media;
  const card = (pauseBackgroundPosters: boolean) => <MediaMedium photo={photo}
    enableVideoPreview={false} pauseBackgroundPosters={pauseBackgroundPosters} />;
  const view = render(card(false));
  try {
    const original = view.getByRole('img');
    act(() => { jest.advanceTimersByTime(4_000); });
    expect(probe.src).toContain('posterRetry=');
    view.rerender(card(true));
    expect(probe.getAttribute('src')).toBeNull();
    fireEvent.error(original);
    act(() => { jest.advanceTimersByTime(20_000); });
    expect(view.getByRole('img')).toBe(original);
    expect(original.getAttribute('src')).toBe(posterUrl);
    expect(createImage).toHaveBeenCalledTimes(1);

    view.rerender(card(false));
    expect(view.getByRole('img').getAttribute('src')).toContain('posterRetry=');
  } finally {
    view.unmount();
    createImage.mockRestore();
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
    jest.useRealTimers();
  }
});

it('recovers a visible poster after the first cooldown retry and a hidden tab', () => {
  jest.useFakeTimers();
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: true });
  try {
    const photo = {
      id: 'recover-after-return',
      posterUrl: 'https://drive.example/storage/media/recover-poster.jpg',
      blurData: 'data:image/jpeg;base64,dGlueQ==',
    } as Media;
    const { container } = render(<MediaMedium photo={photo} enableVideoPreview={false} />);
    const image = () => container.querySelector('img');
    for (let attempt = 0; attempt < 3; attempt++) { fireEvent.error(image()!); }
    expect(image()?.getAttribute('src')).toBe(photo.blurData);
    act(() => { jest.advanceTimersByTime(5_000); });
    const firstRetrySrc = image()?.getAttribute('src');
    expect(firstRetrySrc).toContain('posterRetry=');
    fireEvent.error(image()!);
    hidden.mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    act(() => { jest.advanceTimersByTime(20_000); });
    expect(image()?.getAttribute('src')).toBe(photo.blurData);

    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    act(() => { jest.advanceTimersByTime(0); });
    expect(image()?.getAttribute('src')).toContain('posterRetry=');
    expect(image()?.getAttribute('src')).not.toBe(firstRetrySrc);
    fireEvent.error(image()!);
    act(() => { jest.advanceTimersByTime(60_000); });
    expect(image()?.getAttribute('src')).toBe(photo.blurData);
  } finally {
    hidden.mockRestore();
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
    jest.useRealTimers();
  }
});

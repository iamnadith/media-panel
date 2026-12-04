import { act, fireEvent, render } from '@testing-library/react';
import type { ReactNode, Ref, ReactEventHandler } from 'react';
import MediaMedium from '@/media/MediaMedium';
import type { Media } from '@/media';

jest.mock('next/navigation', () => ({
  usePathname: () => '/grid',
  useRouter: () => ({ prefetch: jest.fn() }),
}));
jest.mock('../src/app/path', () => ({ pathForMedia: () => '/video' }));
jest.mock('../src/media/sort/path', () => ({ getFeedSortByFromPath: () => undefined }));
jest.mock('../src/media', () => ({
  altTextForMedia: () => 'Video poster',
  getMediaAspectRatio: () => 1,
  getMediaPosterUrl: (photo: Media) => photo.posterUrl ?? '/poster.jpg',
  getMediaPreviewUrl: () => '/preview.mp4',
  isVideoMedia: () => true,
}));
jest.mock('../src/media/media-poster-delivery', () => ({
  isGeneratedDrivePoster: (src: string) => src.startsWith('https://drive.example/'),
}));
jest.mock('../src/components/image/ImageMedium', () => ({
  ref, src, loading, fetchPriority, unoptimized, onError, placeholderOnly, blurDataURL,
}: {
  ref: Ref<HTMLImageElement>
  src: string
  loading: 'lazy' | 'eager'
  fetchPriority: 'auto' | 'high' | 'low'
  unoptimized: boolean
  onError: ReactEventHandler<HTMLImageElement>
  placeholderOnly?: boolean
  blurDataURL?: string
}) => placeholderOnly ? <img src={blurDataURL} alt="Placeholder" /> :
  <img ref={ref} src={src} loading={loading} fetchPriority={fetchPriority}
  data-unoptimized={unoptimized} onError={onError} alt="Poster" />);
jest.mock('../src/components/LinkWithStatus', () => ({
  __esModule: true,
  default: ({ children, ref, onNavigate, trackLoadingStatus }: {
    children: (props: { isLoading: boolean }) => ReactNode
    ref: Ref<HTMLAnchorElement>
    onNavigate?: () => void
    trackLoadingStatus?: boolean
  }) => <a href="/video" ref={ref} data-track-status={trackLoadingStatus} onClick={event => {
    event.preventDefault();
    onNavigate?.();
  }}>{children({ isLoading: false })}</a>,
}));
const mockPreload = jest.fn(() => ({ shouldLoad: true, isInRange: true, isVisible: false }));
jest.mock('../src/media/useMediaPreload', () => () => mockPreload());
jest.mock('../src/media/useMediaScrollRestoration', () => ({ rememberMediaScrollPosition: jest.fn() }));
jest.mock('../src/media/color/MediaColors', () => () => null);

it('starts the closest six background posters and bypasses the queue for a focused card', () => {
  jest.useFakeTimers();
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      const id = Number(this.dataset.position ?? this.parentElement?.dataset.position ?? 0);
      const top = window.innerHeight + (9 - id) * 80;
      return { top, bottom: top + 60 } as DOMRect;
    });
  const photos = Array.from({ length: 9 }, (_, index) => ({
    id: String(index), posterUrl: `https://drive.example/storage/media/${index}-poster.jpg`,
  }) as Media);
  const grid = (showFirst = false, omitSecond = false) => photos
    .filter(photo => !omitSecond || photo.id !== '1')
    .map(photo =>
      <div key={photo.id} data-position={photo.id}>
        <MediaMedium
          photo={photo}
          deferOffscreenMedia
          enableVideoPreview={false}
          previewStartupPriority={showFirst && photo.id === '0'}
        />
      </div>,
    );
  const view = render(grid());
  const posterIds = () => Array.from(view.container.querySelectorAll('img'), img =>
    Number(img.closest<HTMLElement>('[data-position]')?.dataset.position),
  );
  try {
    act(() => { jest.advanceTimersByTime(20); });
    expect(posterIds()).toEqual([3, 4, 5, 6, 7, 8]);

    view.rerender(grid(true, true));
    expect(posterIds()).toEqual([0, 3, 4, 5, 6, 7, 8]);
    expect(view.container.querySelector('[data-position="0"] img')?.getAttribute('fetchpriority'))
      .toBe('high');
    act(() => { jest.advanceTimersByTime(200); });
    expect(posterIds()).toEqual([0, 3, 4, 5, 6, 7, 8]);
    act(() => { jest.advanceTimersByTime(60); });
    expect(posterIds()).toEqual([0, 2, 3, 4, 5, 6, 7, 8]);
  } finally {
    view.unmount();
    mockPreload.mockReturnValue({ shouldLoad: true, isInRange: true, isVisible: false });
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

it('keeps a deep card lightweight and can start a newly selected preview immediately', () => {
  mockPreload.mockReturnValue({ shouldLoad: false, isInRange: false, isVisible: false });
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue({ top: 100, bottom: 200, left: 0, right: 100, width: 100, height: 100 } as DOMRect);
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

    rerender(<MediaMedium photo={photo} deferOffscreenMedia smartPreviewSelected />);
    expect(container.querySelector('a')).toBe(link);
    expect(link?.dataset.trackStatus).toBe('true');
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

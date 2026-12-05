import useVideoPreviewLifecycle, {
  canAutoplayGeneratedVideoPreview,
  canAutoplayLargeVideoPreview,
  getPreviewStartupConcurrency,
  setFullVideoPlaybackActive,
  shouldSuspendVideoPreviews,
} from '@/media/video-preview-lifecycle';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createElement, useRef } from 'react';

class MockIntersectionObserver {
  static instance: MockIntersectionObserver | undefined;
  static warmObservers = new Map<string, MockIntersectionObserver>();
  private callback: IntersectionObserverCallback;

  constructor(
    callback: IntersectionObserverCallback,
    options?: IntersectionObserverInit,
  ) {
    this.callback = callback;
    // The lifecycle uses one exact viewport observer and one warm-up
    // observer. Keep the test handle pointed at the activation observer.
    if (!options?.rootMargin || options.rootMargin === '0px') {
      MockIntersectionObserver.instance = this;
    } else {
      MockIntersectionObserver.warmObservers.set(options.rootMargin, this);
    }
  }

  observe = jest.fn();
  unobserve = jest.fn();
  disconnect = jest.fn();
  takeRecords = jest.fn(() => []);
  root = null;
  rootMargin = '0px';
  thresholds = [0, 0.25, 0.5, 0.75, 1];

  trigger(element: Element, intersectionRatio: number) {
    this.callback([{
      target: element,
      isIntersecting: intersectionRatio > 0,
      intersectionRatio,
      boundingClientRect: element.getBoundingClientRect(),
      intersectionRect: element.getBoundingClientRect(),
      rootBounds: null,
      time: performance.now(),
    }], this as unknown as IntersectionObserver);
  }
}

const observeParent = (element: HTMLElement) => element.parentElement ?? element;

function PreviewProbe({
  id = 'card',
  enabled = true,
  preloadEnabled,
  preloadAheadPx,
  preloadUrl,
  mountOnlyWhenVisible = false,
  requiresCapableDevice = false,
  activeGroupId,
  sequenceStartup = false,
  startupPriority = false,
  observeOuter = false,
}: {
  id?: string
  enabled?: boolean
  preloadEnabled?: boolean
  preloadAheadPx?: number
  preloadUrl?: string
  mountOnlyWhenVisible?: boolean
  requiresCapableDevice?: boolean
  activeGroupId?: string
  sequenceStartup?: boolean
  startupPriority?: boolean
  observeOuter?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null);
  const {
    activationId,
    isActive,
    markPrepared,
    shouldMount,
  } = useVideoPreviewLifecycle({
    ref,
    getObservationTarget: observeOuter ? observeParent : undefined,
    enabled,
    preloadEnabled,
    preloadAheadPx,
    preloadUrl,
    mountOnlyWhenVisible,
    requiresCapableDevice,
    activeGroupId,
    sequenceStartup,
    startupPriority,
  });
  return createElement(
    'div',
    { ref, 'data-testid': id, 'data-activation-id': activationId },
    createElement('img', { alt: 'Poster' }),
    shouldMount
      ? createElement('video', {
        'data-testid': `${id}-preview`,
        'data-active': String(isActive),
        onLoadedData: markPrepared,
      })
      : null,
  );
}

describe('video preview lifecycle policy', () => {
  it('only suspends previews for active fullscreen playback', () => {
    expect(shouldSuspendVideoPreviews({
      isMainVideoActuallyPlaying: true,
      isVideoFullscreen: false,
    })).toBe(false);
    expect(shouldSuspendVideoPreviews({
      isMainVideoActuallyPlaying: true,
      isVideoFullscreen: true,
    })).toBe(true);
  });
  it('disables previews for reduced motion', () => {
    expect(canAutoplayGeneratedVideoPreview({
      reducedMotion: true,
      saveData: false,
      deviceMemory: 8,
      hardwareConcurrency: 8,
    })).toBe(false);
  });

  it('respects Data Saver without numerically limiting normal playback', () => {
    expect(canAutoplayGeneratedVideoPreview({
      reducedMotion: false,
      saveData: true,
      deviceMemory: 8,
      hardwareConcurrency: 8,
    })).toBe(false);
    expect(canAutoplayGeneratedVideoPreview({
      reducedMotion: false,
      saveData: false,
      deviceMemory: 4,
      hardwareConcurrency: 4,
    })).toBe(true);
  });

  it('allows full-video fallback only on capable desktops', () => {
    expect(canAutoplayLargeVideoPreview({
      reducedMotion: false,
      saveData: false,
      deviceMemory: 8,
      hardwareConcurrency: 8,
      isMobile: false,
    })).toBe(true);
    expect(canAutoplayLargeVideoPreview({
      reducedMotion: false,
      saveData: false,
      deviceMemory: 4,
      hardwareConcurrency: 8,
      isMobile: false,
    })).toBe(true);
    expect(canAutoplayLargeVideoPreview({
      reducedMotion: false,
      saveData: true,
      deviceMemory: 8,
      hardwareConcurrency: 8,
      isMobile: false,
    })).toBe(false);
  });

  it('keeps playing while visible and unmounts after leaving the viewport', () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({
        matches: false,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      }),
    });
    Object.defineProperty(global, 'IntersectionObserver', {
      configurable: true,
      value: MockIntersectionObserver,
    });

    const { unmount } = render(createElement(PreviewProbe));
    const card = screen.getByTestId('card');
    expect(screen.getByAltText('Poster')).toBeTruthy();
    expect(screen.queryByTestId('card-preview')).toBeNull();

    act(() => {
      MockIntersectionObserver.instance?.trigger(card, 0);
    });
    expect(screen.queryByTestId('card-preview')).toBeNull();

    act(() => {
      MockIntersectionObserver.instance?.trigger(card, 0.01);
    });
    expect(screen.getByTestId('card-preview')).toBeTruthy();
    expect(screen.getByAltText('Poster')).toBeTruthy();
    expect(card.getAttribute('data-activation-id')).toBe('1');

    act(() => window.dispatchEvent(new Event('scroll')));
    expect(screen.getByTestId('card-preview')).toBeTruthy();
    expect(screen.getByAltText('Poster')).toBeTruthy();

    act(() => {
      MockIntersectionObserver.instance?.trigger(card, 0);
    });
    expect(screen.queryByTestId('card-preview')).toBeNull();
    expect(card.getAttribute('data-activation-id')).toBe('1');

    act(() => {
      MockIntersectionObserver.instance?.trigger(card, 0.01);
    });
    expect(screen.getByTestId('card-preview')).toBeTruthy();
    expect(card.getAttribute('data-activation-id')).toBe('2');

    unmount();
  });

  it('observes the outer tile and keeps an active video when preload eligibility changes', () => {
    Object.defineProperty(global, 'IntersectionObserver', {
      configurable: true,
      value: MockIntersectionObserver,
    });
    const probe = (preloadEnabled: boolean) => createElement(
      'section', { 'data-testid': 'outer-tile' },
      createElement(PreviewProbe, { observeOuter: true, preloadEnabled, preloadAheadPx: 320 }),
    );
    const view = render(probe(true));
    const tile = screen.getByTestId('outer-tile');
    const viewportObserver = MockIntersectionObserver.instance!;
    const preloadObserver = MockIntersectionObserver.warmObservers.get('320px 0px')!;
    expect(viewportObserver.observe).toHaveBeenCalledWith(tile);
    expect(preloadObserver.observe).toHaveBeenCalledWith(tile);
    act(() => viewportObserver.trigger(tile, 0.8));
    const video = screen.getByTestId('card-preview');

    view.rerender(probe(false));
    expect(preloadObserver.unobserve).toHaveBeenCalledWith(tile);
    expect(viewportObserver.unobserve).not.toHaveBeenCalled();
    expect(screen.getByTestId('card-preview')).toBe(video);
    expect(screen.getByTestId('card').getAttribute('data-activation-id')).toBe('1');

    view.rerender(probe(true));
    expect(preloadObserver.observe).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('card-preview')).toBe(video);
  });

  it('remounts visible previews after a mobile lock and resume', async () => {
    const originalHidden = Object.getOwnPropertyDescriptor(document, 'hidden');
    let hidden = false;
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => hidden,
    });
    const rectSpy = jest.spyOn(
      HTMLElement.prototype,
      'getBoundingClientRect',
    ).mockReturnValue({
      bottom: 300,
      height: 200,
      left: 0,
      right: 300,
      top: 100,
      width: 300,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    });
    const { unmount } = render(createElement(PreviewProbe));
    const card = screen.getByTestId('card');
    act(() => {
      MockIntersectionObserver.instance?.trigger(card, 0.8);
    });
    expect(screen.getByTestId('card-preview')).toBeTruthy();

    act(() => {
      hidden = true;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(screen.queryByTestId('card-preview')).toBeNull();

    await act(async () => {
      hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise<void>(resolve => {
        window.requestAnimationFrame(() => resolve());
      });
    });
    expect(screen.getByTestId('card-preview')).toBeTruthy();
    expect(card.getAttribute('data-activation-id')).toBe('2');

    unmount();
    rectSpy.mockRestore();
    if (originalHidden) {
      Object.defineProperty(document, 'hidden', originalHidden);
    } else {
      delete (document as { hidden?: boolean }).hidden;
    }
  });

  it('releases stale full-player suppression when grid previews mount', () => {
    const rectSpy = jest.spyOn(
      HTMLElement.prototype,
      'getBoundingClientRect',
    ).mockReturnValue({
      bottom: 300,
      height: 200,
      left: 0,
      right: 300,
      top: 100,
      width: 300,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    });
    const first = render(createElement(PreviewProbe, { id: 'full-card' }));
    expect(screen.getByTestId('full-card-preview')).toBeTruthy();

    act(() => setFullVideoPlaybackActive(true));
    expect(screen.queryByTestId('full-card-preview')).toBeNull();
    first.unmount();

    const grid = render(createElement(PreviewProbe, { id: 'grid-card' }));
    expect(screen.getByTestId('grid-card-preview')).toBeTruthy();

    grid.unmount();
    setFullVideoPlaybackActive(false);
    rectSpy.mockRestore();
  });

  it('does not treat persistent picture-in-picture as fullscreen', () => {
    const pictureInPictureDescriptor = Object.getOwnPropertyDescriptor(
      document,
      'pictureInPictureElement',
    );
    const pipVideo = document.createElement('video');
    Object.defineProperty(document, 'pictureInPictureElement', {
      configurable: true,
      value: pipVideo,
    });
    const rectSpy = jest.spyOn(
      HTMLElement.prototype,
      'getBoundingClientRect',
    ).mockReturnValue({
      bottom: 300,
      height: 200,
      left: 0,
      right: 300,
      top: 100,
      width: 300,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    });
    const preview = render(createElement(PreviewProbe, { id: 'pip-card' }));

    act(() => setFullVideoPlaybackActive(true));
    expect(screen.queryByTestId('pip-card-preview')).toBeNull();
    act(() => document.dispatchEvent(new Event('fullscreenchange')));
    expect(screen.getByTestId('pip-card-preview')).toBeTruthy();

    preview.unmount();
    setFullVideoPlaybackActive(false);
    rectSpy.mockRestore();
    if (pictureInPictureDescriptor) {
      Object.defineProperty(
        document,
        'pictureInPictureElement',
        pictureInPictureDescriptor,
      );
    } else {
      delete (document as { pictureInPictureElement?: Element })
        .pictureInPictureElement;
    }
  });

  it('mounts every visible generated preview without a numeric cap', () => {
    Object.defineProperty(navigator, 'deviceMemory', {
      configurable: true,
      value: 8,
    });
    Object.defineProperty(navigator, 'hardwareConcurrency', {
      configurable: true,
      value: 8,
    });
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 1200,
    });
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({
        matches: false,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      }),
    });
    Object.defineProperty(global, 'IntersectionObserver', {
      configurable: true,
      value: MockIntersectionObserver,
    });

    const { unmount } = render(createElement(
      'section',
      {},
      ...Array.from({ length: 12 }, (_, index) =>
        createElement(PreviewProbe, {
          id: `card-${index}`,
          key: index,
        })),
    ));
    const cards = screen.getAllByTestId(/^card-\d+$/);
    act(() => cards.forEach(card => {
      MockIntersectionObserver.instance?.trigger(card, 0.8);
    }));

    expect(screen.getAllByTestId(/^card-\d+-preview$/)).toHaveLength(12);
    expect(screen.getAllByAltText('Poster')).toHaveLength(12);
    unmount();
  });

  it('uses five preview startup decoders on every device class', () => {
    expect(getPreviewStartupConcurrency({
      reducedMotion: false,
      saveData: false,
      hardwareConcurrency: 16,
      isMobile: true,
    })).toBe(5);
    expect(getPreviewStartupConcurrency({
      reducedMotion: false,
      saveData: false,
      deviceMemory: 8,
      hardwareConcurrency: 8,
      isMobile: false,
    })).toBe(5);
    expect(getPreviewStartupConcurrency({
      reducedMotion: true,
      saveData: true,
      hardwareConcurrency: 2,
      isMobile: false,
    })).toBe(5);
  });

  it('starts five decoders with interaction first and activates decoded videos immediately', () => {
    const { unmount } = render(createElement(
      'section',
      {},
      ...Array.from({ length: 7 }, (_, index) =>
        createElement(PreviewProbe, {
          activeGroupId: 'grid-startup',
          id: `sequence-${index}`,
          key: index,
          sequenceStartup: true,
          startupPriority: index === 6,
        })),
    ));
    const cards = screen.getAllByTestId(/^sequence-\d+$/);
    act(() => cards.forEach(card => {
      MockIntersectionObserver.instance?.trigger(card, 0.8);
    }));

    expect(screen.getAllByTestId(/^sequence-\d+-preview$/)).toHaveLength(5);
    expect(screen.getByTestId('sequence-6-preview')
      .getAttribute('data-active')).toBe('false');
    expect(screen.getByTestId('sequence-0-preview')).toBeTruthy();
    expect(screen.getByTestId('sequence-3-preview')).toBeTruthy();
    expect(screen.queryByTestId('sequence-4-preview')).toBeNull();
    expect(screen.queryByTestId('sequence-5-preview')).toBeNull();

    fireEvent.loadedData(screen.getByTestId('sequence-6-preview'));
    expect(screen.getByTestId('sequence-6-preview')
      .getAttribute('data-active')).toBe('true');
    act(() => MockIntersectionObserver.instance?.trigger(cards[0], 0.8));
    expect(screen.getAllByTestId(/^sequence-\d+-preview$/)).toHaveLength(6);
    unmount();
  });

  it('shares the five-decoder budget across visible grid batches', () => {
    const { unmount } = render(createElement(
      'section',
      {},
      ...Array.from({ length: 6 }, (_, index) => createElement(PreviewProbe, {
        activeGroupId: `batch-${index}`,
        id: `batch-${index}-card`,
        key: index,
        sequenceStartup: true,
      })),
    ));
    const cards = screen.getAllByTestId(/^batch-\d-card$/);
    act(() => cards.forEach(card => {
      MockIntersectionObserver.instance?.trigger(card, 0.8);
    }));

    expect(screen.getAllByTestId(/^batch-\d-card-preview$/)).toHaveLength(5);
    fireEvent.loadedData(screen.getByTestId('batch-0-card-preview'));
    expect(screen.getByTestId('batch-0-card-preview')
      .getAttribute('data-active')).toBe('true');
    act(() => MockIntersectionObserver.instance?.trigger(cards[0], 0.8));
    expect(screen.getAllByTestId(/^batch-\d-card-preview$/)).toHaveLength(6);
    unmount();
  });

  it('reconciles newly mounted passive preview cards in one animation frame', () => {
    jest.useFakeTimers();
    const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(10, 10, 200, 100));
    const frame = jest.spyOn(window, 'requestAnimationFrame');
    const view = render(createElement('section', {},
      ...Array.from({ length: 7 }, (_, index) => createElement(PreviewProbe, {
        id: `passive-${index}`, key: index, activeGroupId: 'passive', sequenceStartup: true,
      })),
    ));
    try {
      expect(screen.queryAllByTestId(/^passive-\d+-preview$/)).toHaveLength(0);
      expect(frame).toHaveBeenCalledTimes(1);
      expect(bounds).toHaveBeenCalledTimes(7);
      act(() => jest.advanceTimersToNextFrame());
      expect(screen.getAllByTestId(/^passive-\d+-preview$/)).toHaveLength(5);
    } finally {
      view.unmount();
      frame.mockRestore();
      bounds.mockRestore();
      jest.useRealTimers();
    }
  });

  it('skips measuring offscreen warm candidates until a startup slot opens', () => {
    jest.useFakeTimers();
    const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const top = this.dataset.testid?.startsWith('warm-') ? window.innerHeight + 40 : 10;
        return new DOMRect(10, top, 200, 100);
      });
    const view = render(createElement('section', {},
      ...Array.from({ length: 8 }, (_, index) => createElement(PreviewProbe, {
        id: index < 5 ? `visible-${index}` : `warm-${index}`,
        key: index,
        activeGroupId: 'grid',
        sequenceStartup: true,
        preloadEnabled: true,
        preloadUrl: '/preview.mp4',
      })),
    ));
    try {
      bounds.mockClear();
      act(() => jest.advanceTimersToNextFrame());
      expect(screen.getAllByTestId(/^visible-\d+-preview$/)).toHaveLength(5);
      expect(screen.queryByTestId('warm-5-preview')).toBeNull();
      expect(bounds.mock.contexts.some(card => card.dataset.testid?.startsWith('warm-')))
        .toBe(false);

      fireEvent.loadedData(screen.getByTestId('visible-0-preview'));
      act(() => jest.advanceTimersToNextFrame());
      expect(screen.getByTestId('warm-5-preview').getAttribute('data-active')).toBe('false');
    } finally {
      view.unmount();
      bounds.mockRestore();
      jest.useRealTimers();
    }
  });

  it('lets the viewport observer handle resize without remeasuring offscreen cards', () => {
    jest.useFakeTimers();
    const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => new DOMRect(10, window.innerHeight + 4000, 160, 90));
    const view = render(createElement('section', {},
      ...Array.from({ length: 30 }, (_, index) => createElement(PreviewProbe, {
        id: `far-${index}`, key: index, sequenceStartup: true, activeGroupId: 'grid',
      })),
    ));
    try {
      act(() => jest.advanceTimersToNextFrame());
      bounds.mockClear();
      fireEvent(window, new Event('resize'));
      act(() => jest.advanceTimersToNextFrame());
      expect(bounds).not.toHaveBeenCalled();
      expect(screen.queryAllByTestId(/^far-\d+-preview$/)).toHaveLength(0);

      act(() => MockIntersectionObserver.instance?.trigger(screen.getByTestId('far-29'), 0.8));
      expect(screen.getByTestId('far-29-preview')).toBeTruthy();
    } finally {
      view.unmount();
      bounds.mockRestore();
      jest.useRealTimers();
    }
  });

  it('mounts every visible capable-device fallback without a numeric cap', () => {
    const { unmount } = render(createElement(
      'section',
      {},
      ...Array.from({ length: 5 }, (_, index) =>
        createElement(PreviewProbe, {
          id: `large-${index}`,
          key: index,
          requiresCapableDevice: true,
        })),
    ));
    const cards = screen.getAllByTestId(/^large-\d$/);
    act(() => cards.forEach(card => {
      MockIntersectionObserver.instance?.trigger(card, 0.8);
    }));

    expect(screen.getAllByTestId(/^large-\d-preview$/)).toHaveLength(5);
    unmount();
  });

  it('mounts the real preview ahead of the viewport without activating it', () => {
    const rect = {
      bottom: 300,
      height: 200,
      left: 0,
      right: 300,
      top: 100,
      width: 300,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    };
    const rectSpy = jest.spyOn(
      HTMLElement.prototype,
      'getBoundingClientRect',
    ).mockReturnValue(rect);
    const { unmount } = render(createElement(PreviewProbe, {
      enabled: false,
      preloadEnabled: true,
      preloadUrl: 'https://example.com/preview.mp4',
    }));

    const preview = screen.getByTestId('card-preview');
    expect(preview.getAttribute('data-active')).toBe('false');
    expect(document.body.querySelector(
      'video[data-media-preview-warmup="true"]',
    )).toBeNull();

    act(() => window.dispatchEvent(new Event('scroll')));
    expect(screen.getByTestId('card-preview')).toBe(preview);

    unmount();
    rectSpy.mockRestore();
  });

  it('does not warm detail previews outside the viewport', () => {
    const rect = {
      bottom: 300,
      height: 200,
      left: 0,
      right: 300,
      top: 100,
      width: 300,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    };
    const rectSpy = jest.spyOn(
      HTMLElement.prototype,
      'getBoundingClientRect',
    ).mockReturnValue(rect);
    const { unmount } = render(createElement(PreviewProbe, {
      enabled: false,
      preloadEnabled: true,
      preloadUrl: 'https://example.com/preview.mp4',
      mountOnlyWhenVisible: true,
    }));

    expect(screen.queryByTestId('card-preview')).toBeNull();

    unmount();
    rectSpy.mockRestore();
  });

  it('prepares a detail preview near the viewport and reuses it in view', () => {
    jest.useFakeTimers();
    const rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, window.innerHeight + 600, 200, 100));
    try {
      const { unmount } = render(createElement(PreviewProbe, {
        preloadEnabled: true,
        preloadAheadPx: 320,
        preloadUrl: 'https://example.com/detail-preview.mp4',
        activeGroupId: 'detail',
        sequenceStartup: true,
      }));
      act(() => jest.advanceTimersToNextFrame());
      expect(screen.queryByTestId('card-preview')).toBeNull();
      const card = screen.getByTestId('card');
      rectSpy.mockReturnValue(new DOMRect(0, window.innerHeight + 150, 200, 100));
      act(() => {
        MockIntersectionObserver.warmObservers.get('320px 0px')!.trigger(card, 1);
        jest.advanceTimersToNextFrame();
      });
      const preparedVideo = screen.getByTestId('card-preview');
      expect(preparedVideo.getAttribute('data-active')).toBe('false');
      fireEvent.loadedData(preparedVideo);
      act(() => {
        MockIntersectionObserver.instance!.trigger(card, 1);
        jest.advanceTimersToNextFrame();
      });
      expect(screen.getByTestId('card-preview')).toBe(preparedVideo);
      expect(preparedVideo.getAttribute('data-active')).toBe('true');
      unmount();
    } finally {
      rectSpy.mockRestore();
      jest.useRealTimers();
    }
  });
});

import useVideoPreviewLifecycle, {
  canAutoplayLargeVideoPreview,
  getVideoPreviewLimit,
} from '@/media/video-preview-lifecycle';
import { act, render, screen } from '@testing-library/react';
import { createElement, useRef } from 'react';

class MockIntersectionObserver {
  static instance: MockIntersectionObserver | undefined;
  private callback: IntersectionObserverCallback;

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    MockIntersectionObserver.instance = this;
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

function PreviewProbe({
  id = 'card',
  requiresCapableDevice = false,
}: {
  id?: string
  requiresCapableDevice?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null);
  const isActive = useVideoPreviewLifecycle({
    ref,
    enabled: true,
    requiresCapableDevice,
  });
  return createElement(
    'div',
    { ref, 'data-testid': id },
    createElement('img', { alt: 'Poster' }),
    isActive
      ? createElement('video', { 'data-testid': `${id}-preview` })
      : null,
  );
}

describe('video preview lifecycle policy', () => {
  it('disables previews for reduced motion', () => {
    expect(getVideoPreviewLimit({
      reducedMotion: true,
      saveData: false,
      deviceMemory: 8,
      hardwareConcurrency: 8,
    })).toBe(0);
  });

  it('respects Data Saver and otherwise keeps a four-preview baseline', () => {
    expect(getVideoPreviewLimit({
      reducedMotion: false,
      saveData: true,
      deviceMemory: 8,
      hardwareConcurrency: 8,
    })).toBe(1);
    expect(getVideoPreviewLimit({
      reducedMotion: false,
      saveData: false,
      deviceMemory: 4,
      hardwareConcurrency: 4,
    })).toBe(4);
  });

  it('allows six previews on capable desktops', () => {
    expect(getVideoPreviewLimit({
      reducedMotion: false,
      saveData: false,
      deviceMemory: 8,
      hardwareConcurrency: 8,
      isMobile: false,
    })).toBe(6);
  });

  it('allows six previews on capable mobile devices', () => {
    expect(getVideoPreviewLimit({
      reducedMotion: false,
      saveData: false,
      deviceMemory: 8,
      hardwareConcurrency: 8,
      isMobile: true,
    })).toBe(6);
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
    })).toBe(false);
    expect(canAutoplayLargeVideoPreview({
      reducedMotion: false,
      saveData: true,
      deviceMemory: 8,
      hardwareConcurrency: 8,
      isMobile: false,
    })).toBe(false);
  });

  it('keeps the image mounted and unmounts video while scrolling', () => {
    jest.useFakeTimers();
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

    act(() => window.dispatchEvent(new Event('scroll')));
    expect(screen.queryByTestId('card-preview')).toBeNull();
    expect(screen.getByAltText('Poster')).toBeTruthy();

    act(() => jest.advanceTimersByTime(179));
    expect(screen.queryByTestId('card-preview')).toBeNull();
    act(() => jest.advanceTimersByTime(1));
    expect(screen.getByTestId('card-preview')).toBeTruthy();

    unmount();
    jest.useRealTimers();
  });

  it('mounts only the highest-priority visible previews', () => {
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
      ...Array.from({ length: 5 }, (_, index) =>
        createElement(PreviewProbe, {
          id: `card-${index}`,
          key: index,
        })),
    ));
    const cards = screen.getAllByTestId(/^card-\d$/);
    act(() => cards.forEach(card => {
      MockIntersectionObserver.instance?.trigger(card, 0.8);
    }));

    expect(screen.getAllByTestId(/^card-\d-preview$/)).toHaveLength(5);
    expect(screen.getAllByAltText('Poster')).toHaveLength(5);
    unmount();
  });

  it('charges original-file fallbacks twice against the device budget', () => {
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

    expect(screen.getAllByTestId(/^large-\d-preview$/)).toHaveLength(3);
    unmount();
  });
});

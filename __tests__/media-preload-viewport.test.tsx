import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import useMediaPreload from '@/media/useMediaPreload';

it('marks an on-screen card visible as its batch enables observation', () => {
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      return new DOMRect(10, Number(this.dataset.top), 120, 80);
    });
  const originalObserver = globalThis.IntersectionObserver;
  // Hold observer notifications to make sure rendering can start without them.
  globalThis.IntersectionObserver = jest.fn(() => ({
    observe: jest.fn(), unobserve: jest.fn(), disconnect: jest.fn(),
  })) as unknown as typeof IntersectionObserver;

  function Card({ enabled, top }: { enabled: boolean, top: number }) {
    const ref = useRef<HTMLDivElement>(null);
    const { isVisible } = useMediaPreload({
      ref, enabled, trackViewport: true, deferInitialMeasurement: true,
      measureInitialViewport: true,
    });
    return <div ref={ref} data-testid={top} data-top={top} data-visible={isVisible} />;
  }
  const cards = (enabled: boolean) => <>
    <Card enabled={enabled} top={10} />
    <Card enabled={enabled} top={3000} />
  </>;
  const view = render(cards(false));
  try {
    expect(view.getByTestId('10').dataset.visible).toBe('false');
    view.rerender(cards(true));
    expect(view.getByTestId('10').dataset.visible).toBe('true');
    expect(view.getByTestId('3000').dataset.visible).toBe('false');
  } finally {
    view.unmount();
    bounds.mockRestore();
    globalThis.IntersectionObserver = originalObserver;
  }
});

it('starts loading from the outer tile before the contained link enters view', () => {
  jest.useFakeTimers();
  const originalObserver = globalThis.IntersectionObserver;
  const callbacks = new Map<string, IntersectionObserverCallback>();
  const observe = jest.fn();
  const observer = { observe, unobserve: jest.fn(), disconnect: jest.fn() };
  globalThis.IntersectionObserver = jest.fn((callback, options) => {
    callbacks.set(options?.rootMargin ?? 'viewport', callback);
    return observer;
  }) as unknown as typeof IntersectionObserver;
  const getObservationTarget = (element: HTMLElement) => element.parentElement!;

  function Card() {
    const ref = useRef<HTMLAnchorElement>(null);
    const { shouldLoad, isVisible } = useMediaPreload({
      ref, getObservationTarget, trackViewport: true, deferInitialMeasurement: true,
      preloadAheadPx: 1600, releaseBehindPx: 850,
    });
    return <div data-testid="outer"><a
      ref={ref} data-testid="link" data-load={shouldLoad} data-visible={isVisible}
    /></div>;
  }

  const view = render(<Card />);
  try {
    const outer = view.getByTestId('outer');
    const link = view.getByTestId('link');
    expect(observe.mock.calls).toEqual([[outer], [outer]]);
    expect(link.dataset.load).toBe('false');
    const bounds = new DOMRect(0, 1200, 200, 100);
    act(() => {
      callbacks.get('850px 0px 1600px 0px')!(
        [{
          target: outer, isIntersecting: true, intersectionRatio: 1,
          boundingClientRect: bounds, intersectionRect: bounds, rootBounds: null,
          time: performance.now(),
        }],
        observer as unknown as IntersectionObserver,
      );
      jest.advanceTimersToNextFrame();
    });
    expect(link.dataset.load).toBe('true');
    expect(link.dataset.visible).toBe('false');
  } finally {
    view.unmount();
    globalThis.IntersectionObserver = originalObserver;
    jest.useRealTimers();
  }
});

import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import useMediaPreload from '@/media/useMediaPreload';

it('releases empty ranges and ignores stale preload updates after resize', () => {
  const originalObserver = globalThis.IntersectionObserver;
  const ranges: {
    notify: IntersectionObserverCallback
    observer: IntersectionObserver
  }[] = [];
  globalThis.IntersectionObserver = jest.fn(notify => {
    const observer = {
      observe: jest.fn(), unobserve: jest.fn(), disconnect: jest.fn(),
    } as unknown as IntersectionObserver;
    ranges.push({ notify, observer });
    return observer;
  }) as unknown as typeof IntersectionObserver;

  function Card({ id, distance }: { id: string, distance: number }) {
    const ref = useRef<HTMLDivElement>(null);
    const { shouldLoad } = useMediaPreload({
      ref,
      preloadAheadPx: distance,
      deferInitialMeasurement: true,
      retainAfterLeavingRange: false,
    });
    return <div ref={ref} data-testid={id} data-load={shouldLoad} />;
  }
  const cards = (first: number, second: number) => <>
    <Card id="first" distance={first} />
    <Card id="second" distance={second} />
  </>;
  const view = render(cards(1800, 1800));
  try {
    const first = view.getByTestId('first');
    const second = view.getByTestId('second');
    expect(ranges).toHaveLength(1);
    expect(ranges[0].observer.observe).toHaveBeenCalledTimes(2);
    const bounds = new DOMRect(0, 0, 120, 80);
    const send = (
      { notify, observer }: typeof ranges[number],
      isIntersecting: boolean,
    ) => act(() => notify([{
      target: second, isIntersecting, intersectionRatio: isIntersecting ? 1 : 0,
      boundingClientRect: bounds, intersectionRect: isIntersecting ? bounds : new DOMRect(),
      rootBounds: null, time: performance.now(),
    }], observer));
    send(ranges[0], true);
    expect(second.dataset.load).toBe('true');

    view.rerender(cards(1400, 1800));
    expect(ranges[0].observer.unobserve).toHaveBeenCalledWith(first);
    expect(ranges[0].observer.disconnect).not.toHaveBeenCalled();
    view.rerender(cards(1400, 1400));
    expect(ranges).toHaveLength(2);
    expect(ranges[0].observer.disconnect).toHaveBeenCalledTimes(1);

    send(ranges[1], false);
    expect(second.dataset.load).toBe('false');
    send(ranges[0], true);
    expect(second.dataset.load).toBe('false');
    send(ranges[1], true);
    expect(second.dataset.load).toBe('true');
  } finally {
    view.unmount();
    globalThis.IntersectionObserver = originalObserver;
  }
});

it('tracks viewport priority without starting a preload range for native lazy posters', () => {
  const originalObserver = globalThis.IntersectionObserver;
  const observe = jest.fn();
  const disconnect = jest.fn();
  let notify!: IntersectionObserverCallback;
  const createObserver = jest.fn(callback => {
    notify = callback;
    return { observe, disconnect, unobserve: jest.fn() };
  });
  globalThis.IntersectionObserver = createObserver as unknown as typeof IntersectionObserver;

  function Card() {
    const ref = useRef<HTMLDivElement>(null);
    const { isVisible, shouldLoad } = useMediaPreload({
      ref, trackViewport: true, trackPreloadRange: false, deferInitialMeasurement: true,
    });
    return <div ref={ref} data-testid="poster" data-visible={isVisible} data-load={shouldLoad} />;
  }

  const view = render(<Card />);
  try {
    const target = view.getByTestId('poster');
    expect(createObserver).toHaveBeenCalledTimes(1);
    expect(observe).toHaveBeenCalledWith(target);
    const bounds = new DOMRect(0, 0, 120, 80);
    act(() => notify([{
      target, isIntersecting: true, time: performance.now(),
      boundingClientRect: bounds, intersectionRect: bounds,
      intersectionRatio: 1, rootBounds: null,
    }], createObserver.mock.results[0].value));
    expect(target.dataset.visible).toBe('true');
    expect(target.dataset.load).toBe('false');
    view.unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    globalThis.IntersectionObserver = originalObserver;
  }
});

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

it('starts loading from the outer tile without waiting for another frame', () => {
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
    });
    expect(link.dataset.load).toBe('true');
    expect(link.dataset.visible).toBe('false');
  } finally {
    view.unmount();
    globalThis.IntersectionObserver = originalObserver;
  }
});

it('promotes visible posters from preload geometry and ignores stale or clipped entries', () => {
  const originalObserver = globalThis.IntersectionObserver;
  const callbacks = new Map<string, IntersectionObserverCallback>();
  const observer = {
    observe: jest.fn(), unobserve: jest.fn(), disconnect: jest.fn(),
  } as unknown as IntersectionObserver;
  globalThis.IntersectionObserver = jest.fn((callback, options) => {
    callbacks.set(options?.rootMargin ?? 'viewport', callback);
    return observer;
  }) as unknown as typeof IntersectionObserver;

  function Card() {
    const ref = useRef<HTMLDivElement>(null);
    const { shouldLoad, isVisible } = useMediaPreload({
      ref, trackViewport: true, deferInitialMeasurement: true,
    });
    return <div ref={ref} data-testid="card" data-load={shouldLoad} data-visible={isVisible} />;
  }

  const view = render(<Card />);
  try {
    const target = view.getByTestId('card');
    const notifyRange = callbacks.get('500px 0px 2000px 0px')!;
    const notifyViewport = callbacks.get('viewport')!;
    const visibleRect = new DOMRect(0, 10, 120, 80);
    const boundingClientRect = new DOMRect(0, 0, 120, window.innerHeight + 200);
    const notify = (callback: IntersectionObserverCallback, time: number,
      intersectionRect = visibleRect, isIntersecting = true) => act(() => {
      callback([{
        target, time, isIntersecting, boundingClientRect, intersectionRect,
        intersectionRatio: intersectionRect.height / boundingClientRect.height,
        rootBounds: null,
      }], observer);
    });

    notify(notifyRange, 10);
    expect(target.dataset.load).toBe('true');
    expect(target.dataset.visible).toBe('true');
    notify(notifyRange, 12, new DOMRect(), false);
    notify(notifyViewport, 11);
    expect(target.dataset.visible).toBe('false');
    notify(notifyViewport, 30, new DOMRect(), false);
    notify(notifyRange, 20);
    expect(target.dataset.visible).toBe('false');
    notify(notifyRange, 40, new DOMRect(0, window.innerHeight + 40, 120, 80));
    expect(target.dataset.visible).toBe('false');
    notify(notifyRange, 50);
    notify(notifyViewport, 50, new DOMRect(), false);
    notify(notifyRange, 50);
    expect(target.dataset.visible).toBe('false');
  } finally {
    view.unmount();
    globalThis.IntersectionObserver = originalObserver;
  }
});

it('raises poster priority from pending viewport records on return', () => {
  const originalObserver = globalThis.IntersectionObserver;
  const rangeRecords = jest.fn(() => []);
  const viewportRecords = jest.fn<IntersectionObserverEntry[], []>(() => []);
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  let notifyViewport!: IntersectionObserverCallback;
  const viewportObserver = {
    observe: jest.fn(), unobserve: jest.fn(), disconnect: jest.fn(), takeRecords: viewportRecords,
  } as unknown as IntersectionObserver;
  globalThis.IntersectionObserver = jest.fn((callback, options) => {
    if (!options?.rootMargin) {
      notifyViewport = callback;
      return viewportObserver;
    }
    return { observe: jest.fn(), unobserve: jest.fn(), disconnect: jest.fn(), takeRecords: rangeRecords };
  }) as unknown as typeof IntersectionObserver;
  function Card() {
    const ref = useRef<HTMLDivElement>(null);
    const { isVisible } = useMediaPreload({ ref, trackViewport: true, deferInitialMeasurement: true });
    return <div ref={ref} data-testid="returning-card" data-visible={isVisible} />;
  }
  const view = render(<Card />);
  try {
    const target = view.getByTestId('returning-card');
    const bounds = new DOMRect(0, 10, 120, 80);
    const entry = {
      target, isIntersecting: true, boundingClientRect: bounds,
      intersectionRatio: 1, intersectionRect: bounds, rootBounds: null,
      time: performance.now(),
    };
    hidden.mockReturnValue(true);
    act(() => notifyViewport([entry], viewportObserver));
    expect(target.dataset.visible).toBe('false');
    hidden.mockReturnValue(false);
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(target.dataset.visible).toBe('true');

    act(() => notifyViewport([{ ...entry, isIntersecting: false }], viewportObserver));
    expect(target.dataset.visible).toBe('false');
    viewportRecords.mockReturnValueOnce([entry]);
    act(() => window.dispatchEvent(new Event('pageshow')));
    expect(target.dataset.visible).toBe('true');
  } finally {
    view.unmount();
    hidden.mockRestore();
    globalThis.IntersectionObserver = originalObserver;
  }
});

it('releases the oldest offscreen posters when a preload update only contains exits', () => {
  const originalObserver = globalThis.IntersectionObserver;
  let notify!: IntersectionObserverCallback;
  const observer = {
    observe: jest.fn(), unobserve: jest.fn(), disconnect: jest.fn(),
  } as unknown as IntersectionObserver;
  globalThis.IntersectionObserver = jest.fn(callback => {
    notify = callback;
    return observer;
  }) as unknown as typeof IntersectionObserver;

  function Card() {
    const ref = useRef<HTMLDivElement>(null);
    const { shouldLoad } = useMediaPreload({ ref, deferInitialMeasurement: true });
    return <div ref={ref} data-testid="card" data-load={shouldLoad} />;
  }

  const view = render(<>{Array.from({ length: 64 }, (_, index) => <Card key={index} />)}</>);
  try {
    const cards = view.getAllByTestId('card');
    const send = (items: HTMLElement[], isIntersecting: boolean) => {
      const bounds = new DOMRect(0, 0, 120, 80);
      const changes = items.map(target => ({
        target, isIntersecting, boundingClientRect: bounds,
        intersectionRect: isIntersecting ? bounds : new DOMRect(),
        intersectionRatio: isIntersecting ? 1 : 0,
        rootBounds: null, time: performance.now(),
      }));
      act(() => notify(changes, observer));
    };
    const loaded = () => cards.filter(card => card.dataset.load === 'true');
    send(cards, true);
    expect(loaded()).toEqual(cards);

    send(cards.slice(0, 32), false);
    expect(loaded()).toEqual(cards.slice(16));

    send(cards.slice(0, 1), true);
    expect(loaded()).toEqual([cards[0], ...cards.slice(17)]);
  } finally {
    view.unmount();
    globalThis.IntersectionObserver = originalObserver;
  }
});

it('uses observer geometry and keeps no retained load state for mounted full-size posters', () => {
  const originalObserver = globalThis.IntersectionObserver;
  let notify!: IntersectionObserverCallback;
  const observer = { observe: jest.fn(), unobserve: jest.fn(), disconnect: jest.fn() } as unknown as IntersectionObserver;
  globalThis.IntersectionObserver = jest.fn(callback => {
    notify = callback;
    return observer;
  }) as unknown as typeof IntersectionObserver;
  const measure = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect');

  function Card() {
    const ref = useRef<HTMLDivElement>(null);
    const { shouldLoad } = useMediaPreload({
      ref, deferInitialMeasurement: true, retainAfterLeavingRange: false,
    });
    return <div ref={ref} data-testid="full-poster" data-load={shouldLoad} />;
  }

  const view = render(<Card />);
  try {
    const target = view.getByTestId('full-poster');
    expect(measure).not.toHaveBeenCalled();
    expect(observer.observe).toHaveBeenCalledWith(target);
    const bounds = new DOMRect(0, 0, 120, 80);
    const send = (isIntersecting: boolean) => act(() => notify([{
      target, isIntersecting, boundingClientRect: bounds,
      intersectionRect: isIntersecting ? bounds : new DOMRect(),
      intersectionRatio: isIntersecting ? 1 : 0, rootBounds: null, time: performance.now(),
    }], observer));
    send(true);
    expect(target.dataset.load).toBe('true');
    send(false);
    expect(target.dataset.load).toBe('false');
  } finally {
    view.unmount();
    measure.mockRestore();
    globalThis.IntersectionObserver = originalObserver;
  }
});

it('measures a grouped viewport once and skips tile rectangles in offscreen groups', async () => {
  const originalObserver = globalThis.IntersectionObserver;
  const observe = jest.fn();
  globalThis.IntersectionObserver = jest.fn(() => ({
    observe, unobserve: jest.fn(), disconnect: jest.fn(),
  })) as unknown as typeof IntersectionObserver;
  const reads: string[] = [];
  const bounds = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: HTMLElement) {
      reads.push(this.dataset.testid ?? '');
      return new DOMRect(10, Number(this.dataset.top), 120, 100);
    });

  function Card({ id, top }: { id: string, top: number }) {
    const ref = useRef<HTMLDivElement>(null);
    const { isVisible, isInRange } = useMediaPreload({
      ref, trackViewport: true, deferInitialMeasurement: true, measureInitialViewport: true,
    });
    return <div ref={ref} data-testid={id} data-top={top}
      data-visible={isVisible} data-in-range={isInRange} />;
  }

  const view = render(<>
    <div data-media-grid-layout-group data-testid="onscreen" data-top={10}>
      <Card id="visible-a" top={10} />
      <Card id="visible-b" top={20} />
    </div>
    <div data-media-grid-layout-group data-testid="offscreen" data-top={3000}>
      <Card id="waiting-a" top={3000} />
      <Card id="waiting-b" top={3010} />
    </div>
  </>);
  try {
    expect(reads).toEqual(['onscreen', 'visible-a', 'visible-b', 'offscreen']);
    expect(view.getByTestId('visible-a').dataset.visible).toBe('true');
    expect(view.getByTestId('visible-a').dataset.inRange).toBe('true');
    expect(view.getByTestId('waiting-a').dataset.visible).toBe('false');
    expect(observe).toHaveBeenCalledWith(view.getByTestId('waiting-a'));
    expect(observe).toHaveBeenCalledWith(view.getByTestId('waiting-b'));
    await act(async () => {});
  } finally {
    view.unmount();
    bounds.mockRestore();
    globalThis.IntersectionObserver = originalObserver;
  }
});

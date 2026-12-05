import { act, renderHook } from '@testing-library/react';
import useVisibility from '../src/utility/useVisibility';

it('uses the latest observation when the load-more sentinel crosses the viewport twice', () => {
  const originalObserver = globalThis.IntersectionObserver;
  const observer = { observe: jest.fn(), disconnect: jest.fn() } as unknown as IntersectionObserver;
  let notify!: IntersectionObserverCallback;
  globalThis.IntersectionObserver = jest.fn(callback => {
    notify = callback;
    return observer;
  }) as unknown as typeof IntersectionObserver;

  const sentinel = document.createElement('div');
  const ref = { current: sentinel };
  const onVisible = jest.fn();
  const onHidden = jest.fn();
  const rect = new DOMRect(0, 0, 100, 100);
  const deliver = (...states: boolean[]) => act(() => notify(states.map(isIntersecting => ({
    target: sentinel, isIntersecting,
    boundingClientRect: rect, intersectionRect: isIntersecting ? rect : new DOMRect(),
    intersectionRatio: Number(isIntersecting), rootBounds: rect, time: performance.now(),
  })), observer));
  try {
    const view = renderHook(() => useVisibility({ ref, onVisible, onHidden }));
    deliver(false, true);
    expect(onVisible).toHaveBeenCalledTimes(1);
    expect(onHidden).not.toHaveBeenCalled();

    deliver(true, false);
    deliver();
    expect(onVisible).toHaveBeenCalledTimes(1);
    expect(onHidden).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(observer.disconnect).toHaveBeenCalledTimes(1);
  } finally {
    globalThis.IntersectionObserver = originalObserver;
  }
});

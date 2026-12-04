import { act, renderHook } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import useVideoPreviewLifecycle, { usePriorityVideoPreviewAllowed } from '@/media/video-preview-lifecycle';

it('defers autoplay until motion settings are available and honors later changes', () => {
  const query = Object.assign(new EventTarget(), { matches: true });
  const connection = Object.assign(new EventTarget(), { saveData: true });
  const previousMatchMedia = window.matchMedia;
  const previousConnection = Object.getOwnPropertyDescriptor(navigator, 'connection');
  const matchMedia = jest.fn(() => query);
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: matchMedia });
  Object.defineProperty(navigator, 'connection', { configurable: true, value: connection });
  try {
    function Preview() {
      return usePriorityVideoPreviewAllowed(true) ? <video autoPlay /> : <span />;
    }
    expect(renderToString(<Preview />)).not.toContain('<video');
    expect(matchMedia).not.toHaveBeenCalled();

    const { result, rerender } = renderHook(
      ({ enabled }) => usePriorityVideoPreviewAllowed(enabled),
      { initialProps: { enabled: true } },
    );
    expect(result.current).toBe(false);
    act(() => {
      query.matches = false;
      query.dispatchEvent(new Event('change'));
    });
    expect(result.current).toBe(false);
    act(() => {
      connection.saveData = false;
      connection.dispatchEvent(new Event('change'));
    });
    expect(result.current).toBe(true);
    rerender({ enabled: false });
    expect(result.current).toBe(false);
  } finally {
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: previousMatchMedia });
    if (previousConnection) {
      Object.defineProperty(navigator, 'connection', previousConnection);
    } else {
      Reflect.deleteProperty(navigator, 'connection');
    }
  }
});

it('starts a warmed preview on hover before the visibility observer catches up', async () => {
  const element = document.createElement('div');
  let top = window.innerHeight + 400;
  jest.spyOn(element, 'getBoundingClientRect').mockImplementation(() => ({
    top, bottom: top + 100, left: 0, right: 100, width: 100, height: 100,
  }) as DOMRect);
  const ref = { current: element };
  const { result, rerender } = renderHook(({ targeted }) => useVideoPreviewLifecycle({
    ref,
    enabled: targeted,
    startupPriority: targeted,
    preloadEnabled: true,
    preloadUrl: 'preview.mp4',
    activeGroupId: 'test-grid',
    sequenceStartup: true,
  }), { initialProps: { targeted: false } });

  await act(async () => {
    await new Promise<void>(resolve => window.requestAnimationFrame(() => resolve()));
  });
  expect(result.current.shouldMount).toBe(true);
  act(() => { result.current.markPrepared(); });
  expect(result.current.isActive).toBe(false);
  top = 100;
  rerender({ targeted: true });
  expect(result.current.shouldMount).toBe(true);
  expect(result.current.isActive).toBe(true);
});

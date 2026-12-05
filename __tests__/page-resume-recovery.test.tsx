import { act, fireEvent, render } from '@testing-library/react';
import PageResumeRecovery from '@/app/PageResumeRecovery';
import { rotateShuffleSeedAction } from '@/media/sort/shuffle-actions';
import { PRESERVE_SHUFFLE_ON_RELOAD_COOKIE, SHUFFLE_ROTATED_ON_RELOAD_COOKIE } from '@/media/sort';

const mockRefresh = jest.fn();
const mockRouter = { refresh: mockRefresh };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));
jest.mock('../src/media/sort/shuffle-actions', () => ({ rotateShuffleSeedAction: jest.fn(async () => {}) }));

it.each([
  ['reload', undefined, true],
  ['reload', PRESERVE_SHUFFLE_ON_RELOAD_COOKIE, false],
  ['reload', SHUFFLE_ROTATED_ON_RELOAD_COOKIE, false],
  ['back_forward', undefined, false],
  ['navigate', undefined, false],
] as const)('checks navigation type %s with reload marker %s only once', (type, marker, shouldRotate) => {
  const prior = Object.getOwnPropertyDescriptor(performance, 'getEntriesByType');
  Object.defineProperty(performance, 'getEntriesByType', {
    configurable: true, value: () => [{ type }],
  });
  jest.mocked(rotateShuffleSeedAction).mockClear();
  if (marker) { document.cookie = `${marker}=1;Path=/`; }
  try {
    const view = render(<PageResumeRecovery />, { reactStrictMode: true });
    expect(rotateShuffleSeedAction).toHaveBeenCalledTimes(shouldRotate ? 1 : 0);
    if (marker) { expect(document.cookie).not.toContain(marker); }
    view.unmount();
  } finally {
    if (prior) { Object.defineProperty(performance, 'getEntriesByType', prior); }
    else { Reflect.deleteProperty(performance, 'getEntriesByType'); }
  }
});

it('drops stale repaint work when the page hides again or unmounts', () => {
  jest.useFakeTimers();
  const visibility = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const animate = jest.fn(() => ({ finished: Promise.resolve(), cancel: jest.fn() }));
  const bodyAnimate = Object.getOwnPropertyDescriptor(document.body, 'animate');
  Object.defineProperty(document.body, 'animate', { value: animate, configurable: true });

  const view = render(<>
    <PageResumeRecovery />
    <main data-page-content><div>Grid</div></main>
  </>);
  const main = view.container.querySelector('main')!;
  main.getBoundingClientRect = () => new DOMRect(0, 0, 400, 400);
  try {
    fireEvent(document, new Event('resume'));
    act(() => {
      jest.advanceTimersByTime(120);
      jest.advanceTimersToNextFrame();
    });
    expect(animate).not.toHaveBeenCalled();

    visibility.mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    visibility.mockReturnValue('visible');
    act(() => jest.advanceTimersToNextFrame());
    expect(animate).not.toHaveBeenCalled();

    fireEvent(document, new Event('resume'));
    act(() => jest.advanceTimersByTime(200));
    expect(animate).toHaveBeenCalledTimes(1);
    expect(mockRefresh).not.toHaveBeenCalled();

    fireEvent(document, new Event('resume'));
    act(() => jest.advanceTimersByTime(120));
    view.unmount();
    act(() => jest.advanceTimersByTime(200));
    expect(animate).toHaveBeenCalledTimes(1);
    expect(mockRefresh).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    visibility.mockRestore();
    if (bodyAnimate) { Object.defineProperty(document.body, 'animate', bodyAnimate); }
    else { Reflect.deleteProperty(document.body, 'animate'); }
    jest.useRealTimers();
  }
});

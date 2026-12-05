import { act, fireEvent, render } from '@testing-library/react';
import PageResumeRecovery from '@/app/PageResumeRecovery';
import { rotateShuffleSeedAction } from '@/media/sort/shuffle-actions';
import {
  PRESERVE_SHUFFLE_ON_RELOAD_COOKIE, SHUFFLE_RELOAD_REQUEST_COOKIE, SHUFFLE_ROTATED_ON_RELOAD_COOKIE,
} from '@/media/sort';
import { SHUFFLE_RELOAD_BEFORE_PAINT, SHUFFLE_RELOAD_NAVIGATING, SHUFFLE_RELOAD_PENDING } from '@/media/sort/reload';

const mockRefresh = jest.fn();
const mockRouter = { refresh: mockRefresh };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));
jest.mock('../src/media/sort/shuffle-actions', () => ({ rotateShuffleSeedAction: jest.fn(async () => 'fresh-seed') }));

const runBeforePaint = (path: string, reload: () => void = () => {
  throw new Error('Navigation unavailable');
}) =>
  new Function('location', SHUFFLE_RELOAD_BEFORE_PAINT)(Object.assign(
    new URL(path, 'https://media.example'), { reload },
  ));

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
  jest.useFakeTimers({ doNotFake: ['performance'] });
  try {
    runBeforePaint('/grid/shuffle/descending');
    expect(document.documentElement.hasAttribute(SHUFFLE_RELOAD_PENDING)).toBe(shouldRotate);
    const view = render(<PageResumeRecovery />, { reactStrictMode: true });
    expect(rotateShuffleSeedAction).toHaveBeenCalledTimes(shouldRotate ? 1 : 0);
    if (marker) { expect(document.cookie).not.toContain(marker); }
    view.unmount();
  } finally {
    document.documentElement.removeAttribute(SHUFFLE_RELOAD_PENDING);
    jest.useRealTimers();
    if (prior) { Object.defineProperty(performance, 'getEntriesByType', prior); }
    else { Reflect.deleteProperty(performance, 'getEntriesByType'); }
  }
});

it.each(['/grid/shuffle/descending', '/full/shuffle/descending'])('reveals %s only after the new order commits', async pathname => {
  const prior = Object.getOwnPropertyDescriptor(performance, 'getEntriesByType');
  Object.defineProperty(performance, 'getEntriesByType', {
    configurable: true, value: () => [{ type: 'reload' }],
  });
  jest.useFakeTimers({ doNotFake: ['performance'] });
  const root = document.documentElement;
  let resolveRotation!: (seed: string) => void;
  const rotation = new Promise<string>(resolve => { resolveRotation = resolve; });
  jest.mocked(rotateShuffleSeedAction).mockReturnValueOnce(rotation);
  const page = (seed: string) => <>
    <PageResumeRecovery />
    <main data-page-content><div data-shuffle-feed={seed} /></main>
  </>;
  try {
    runBeforePaint(pathname);
    expect(root.hasAttribute(SHUFFLE_RELOAD_PENDING)).toBe(true);
    const view = render(page('old-seed'));
    await act(async () => { resolveRotation('fresh-seed'); });
    expect(root.hasAttribute(SHUFFLE_RELOAD_PENDING)).toBe(true);
    await act(async () => { view.rerender(page('fresh-seed')); });
    expect(root.hasAttribute(SHUFFLE_RELOAD_PENDING)).toBe(false);
    view.unmount();
  } finally {
    root.removeAttribute(SHUFFLE_RELOAD_PENDING);
    if (prior) { Object.defineProperty(performance, 'getEntriesByType', prior); }
    else { Reflect.deleteProperty(performance, 'getEntriesByType'); }
    jest.useRealTimers();
  }
});

it('requests the new server-rendered order before hydration without repeating the navigation', () => {
  const prior = Object.getOwnPropertyDescriptor(performance, 'getEntriesByType');
  Object.defineProperty(performance, 'getEntriesByType', {
    configurable: true, value: () => [{ type: 'reload' }],
  });
  jest.useFakeTimers({ doNotFake: ['performance'] });
  const root = document.documentElement;
  const reload = jest.fn();
  const path = '/grid/shuffle/descending';
  const withFragment = `${path}#cards`;
  jest.mocked(rotateShuffleSeedAction).mockClear();
  try {
    runBeforePaint(withFragment, reload);
    expect(document.cookie).toContain(`${SHUFFLE_RELOAD_REQUEST_COOKIE}=${encodeURIComponent(path)}`);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(root.hasAttribute(SHUFFLE_RELOAD_NAVIGATING)).toBe(true);
    const view = render(<PageResumeRecovery />);
    expect(rotateShuffleSeedAction).not.toHaveBeenCalled();
    view.unmount();

    root.removeAttribute(SHUFFLE_RELOAD_NAVIGATING);
    runBeforePaint(withFragment, reload);
    expect(reload).toHaveBeenCalledTimes(1);
  } finally {
    root.removeAttribute(SHUFFLE_RELOAD_PENDING);
    root.removeAttribute(SHUFFLE_RELOAD_NAVIGATING);
    document.cookie = `${SHUFFLE_RELOAD_REQUEST_COOKIE}=;Path=/;Max-Age=0`;
    if (prior) { Object.defineProperty(performance, 'getEntriesByType', prior); }
    else { Reflect.deleteProperty(performance, 'getEntriesByType'); }
    jest.useRealTimers();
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

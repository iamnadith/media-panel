import { act, fireEvent, render } from '@testing-library/react';
import PageResumeRecovery from '@/app/PageResumeRecovery';

const mockRefresh = jest.fn();
const mockRouter = { refresh: mockRefresh };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));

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

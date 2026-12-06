import { act, fireEvent, render } from '@testing-library/react';
import MediaDetailStatusRefresh from '@/media/MediaDetailStatusRefresh';
import { announceDetailNavigationStart } from '@/media/detail-navigation-status';

const mockRefresh = jest.fn();
const mockRouter = { refresh: mockRefresh };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));

it.each([
  ['detail navigation', () => announceDetailNavigationStart('next')],
  ['browser Back', () => { fireEvent(window, new PopStateEvent('popstate')); }],
])('defers processing refresh during %s and resumes if the page stays open', (_, navigate) => {
  jest.useFakeTimers();
  const visibility = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  mockRefresh.mockClear();
  const view = render(<MediaDetailStatusRefresh />);
  try {
    act(() => { jest.advanceTimersByTime(29_999); });
    act(navigate);
    act(() => { jest.advanceTimersByTime(3_999); });
    expect(mockRefresh).not.toHaveBeenCalled();
    act(() => { jest.advanceTimersByTime(1); });
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    view.unmount();
    act(() => { jest.advanceTimersByTime(30_000); });
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    visibility.mockRestore();
    jest.useRealTimers();
  }
});

it('coalesces wake and reconnect events and stops polling while unavailable', () => {
  jest.useFakeTimers();
  const visibility = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  const online = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  mockRefresh.mockClear();
  const view = render(<MediaDetailStatusRefresh />);
  try {
    act(() => { jest.advanceTimersByTime(60_000); });
    expect(mockRefresh).not.toHaveBeenCalled();
    visibility.mockReturnValue('visible');
    online.mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    fireEvent(window, new Event('online'));
    act(() => { jest.advanceTimersByTime(1); });
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    act(() => { jest.advanceTimersByTime(30_000); });
    expect(mockRefresh).toHaveBeenCalledTimes(2);
  } finally {
    view.unmount();
    visibility.mockRestore();
    online.mockRestore();
    jest.useRealTimers();
  }
});

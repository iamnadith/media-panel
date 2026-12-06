import { act, fireEvent, render } from '@testing-library/react';
import IdleSessionLogout from '@/auth/IdleSessionLogout';
import { signOutAction } from '@/auth/actions';

jest.mock('../src/app/AppState', () => ({
  useAppState: () => ({ isUserSignedIn: true }),
}));
jest.mock('../src/app/path', () => ({ PATH_SIGN_IN: '/sign-in' }));
jest.mock('../src/auth/actions', () => ({
  signOutAction: jest.fn(() => new Promise(() => undefined)),
}));

const ACTIVITY_KEY = 'media-panel:last-session-activity';
const IDLE_MS = 30 * 60 * 1_000;
const advance = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  localStorage.clear();
  jest.mocked(signOutAction).mockClear();
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('batches wheel activity and uses the precise last activity for logout', () => {
  const write = jest.spyOn(Storage.prototype, 'setItem');
  const initialTime = Date.now();
  const view = render(<IdleSessionLogout />);
  try {
    for (let step = 1; step <= 60; step++) {
      advance(10);
      fireEvent.wheel(window);
    }
    expect(write).toHaveBeenCalledTimes(1);
    advance(410);
    expect(write).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(ACTIVITY_KEY)).toBe(String(initialTime + 600));

    advance(IDLE_MS - 1_010);
    expect(signOutAction).not.toHaveBeenCalled();
    advance(600);
    expect(signOutAction).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
  }
});

it('publishes pending activity on page hide and honors newer activity from another tab', () => {
  const initialTime = Date.now();
  const view = render(<IdleSessionLogout />);
  try {
    advance(100);
    fireEvent.wheel(window);
    fireEvent(window, new Event('pagehide'));
    expect(localStorage.getItem(ACTIVITY_KEY)).toBe(String(initialTime + 100));

    advance(200);
    localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
    advance(IDLE_MS - 300);
    expect(signOutAction).not.toHaveBeenCalled();
    advance(300);
    expect(signOutAction).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
  }
});

it('retries an interrupted idle sign-out without treating it as success', async () => {
  jest.mocked(signOutAction).mockRejectedValueOnce(new Error('offline'));
  const view = render(<IdleSessionLogout />);
  try {
    await act(async () => { jest.advanceTimersByTime(IDLE_MS); });
    expect(signOutAction).toHaveBeenCalledTimes(1);
    advance(14_999);
    expect(signOutAction).toHaveBeenCalledTimes(1);
    advance(1);
    expect(signOutAction).toHaveBeenCalledTimes(2);
  } finally {
    view.unmount();
  }
});

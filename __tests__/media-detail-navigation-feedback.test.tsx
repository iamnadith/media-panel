import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import MediaPrevNextActions from '@/media/MediaPrevNextActions';
import { announceDetailNavigationStart, DETAIL_NAVIGATION_GRACE_MS } from '@/media/detail-navigation-status';

jest.mock('next/navigation', () => ({
  usePathname: () => '/current',
  useRouter: () => ({ back: jest.fn(), replace: jest.fn() }),
}));
jest.mock('../src/media', () => ({}));
jest.mock('../src/app/path', () => ({}));
jest.mock('../src/app/config', () => ({}));
jest.mock('../src/app/AppState', () => ({
  useAppState: () => ({}),
  useAppMediaState: () => ({}),
}));
jest.mock('../src/media/actions', () => ({}));
jest.mock('../src/auth/usePersonalFavorite', () => () => ({}));
jest.mock('../src/components/useNavigateOrRunActionWithToast', () => () => jest.fn());
jest.mock('../src/components/Tooltip', () => ({ children }: { children: ReactNode }) => children);
jest.mock('../src/media/MediaLink', () => ({ children }: { children: ReactNode }) => children);
jest.mock('../src/i18n/state/client', () => ({
  useAppText: () => ({ nav: { prevShort: 'Previous', nextShort: 'Next' } }),
}));

it('restores navigation controls when a detail transition leaves the current page mounted', () => {
  jest.useFakeTimers();
  const view = render(<MediaPrevNextActions
    navigation={{ previous: { id: 'prev', href: '/prev' }, next: { id: 'next', href: '/next' } }}
    hasAiTextGeneration={false}
  />);
  try {
    act(() => announceDetailNavigationStart('next'));
    expect(screen.queryByText('Next')).toBeNull();
    act(() => jest.advanceTimersByTime(DETAIL_NAVIGATION_GRACE_MS - 1));
    expect(screen.queryByText('Next')).toBeNull();

    act(() => announceDetailNavigationStart('previous'));
    act(() => jest.advanceTimersByTime(1));
    expect(screen.getByText('Next')).toBeTruthy();
    expect(screen.queryByText('Previous')).toBeNull();
    act(() => jest.advanceTimersByTime(DETAIL_NAVIGATION_GRACE_MS - 1));
    expect(screen.getByText('Previous')).toBeTruthy();
  } finally {
    view.unmount();
    jest.useRealTimers();
  }
});

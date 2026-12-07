import { act, fireEvent, render, screen } from '@testing-library/react';
import LinkWithStatus from '@/components/LinkWithStatus';
import MediaLink from '@/media/MediaLink';
import type { Media } from '@/media';

const mockPrefetch = jest.fn();
const mockRememberMediaScrollPosition = jest.fn();
const mockUseLinkStatus = jest.fn(() => ({ pending: false }));

jest.mock('next/navigation', () => ({ useRouter: () => ({ prefetch: mockPrefetch }) }));
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ prefetch: _prefetch, onNavigate, ...props }: React.ComponentProps<'a'> & {
    prefetch?: boolean
    onNavigate?: () => void
  }) => <a {...props} onClick={event => { event.preventDefault(); onNavigate?.(); }} />,
  useLinkStatus: () => mockUseLinkStatus(),
}));
jest.mock('../src/app/AppState', () => ({ useAppMediaState: () => ({}) }));
jest.mock('../src/app/path', () => ({ pathForMedia: () => '/media/next' }));
jest.mock('../src/media', () => ({ titleForMedia: () => 'Next media' }));
jest.mock('../src/media/useMediaScrollRestoration', () => ({
  rememberMediaScrollPosition: (...args: unknown[]) => mockRememberMediaScrollPosition(...args),
}));

const pointer = (element: HTMLElement, type: string, pointerType: string) => {
  const event = new MouseEvent(type, { bubbles: true });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  fireEvent(element, event);
};

beforeEach(() => jest.clearAllMocks());

it('starts tracking a navigation without remounting the link content', () => {
  jest.useFakeTimers();
  const link = (trackLoadingStatus: boolean) => <LinkWithStatus href="/grid"
    trackLoadingStatus={trackLoadingStatus} flickerThreshold={0}>
    {({ isLoading }) => <span data-loading={isLoading}>Grid poster</span>}
  </LinkWithStatus>;
  const view = render(link(false));
  try {
    const poster = screen.getByText('Grid poster');
    expect(mockUseLinkStatus).not.toHaveBeenCalled();
    mockUseLinkStatus.mockReturnValue({ pending: true });
    view.rerender(link(true));
    act(() => { jest.runOnlyPendingTimers(); });
    expect(screen.getByText('Grid poster')).toBe(poster);
    expect(poster.getAttribute('data-loading')).toBe('true');

    mockUseLinkStatus.mockReturnValue({ pending: false });
    view.rerender(link(true));
    act(() => { jest.runOnlyPendingTimers(); });
    expect(screen.getByText('Grid poster')).toBe(poster);
    expect(poster.getAttribute('data-loading')).toBe('false');
  } finally {
    mockUseLinkStatus.mockReturnValue({ pending: false });
    view.unmount();
    jest.useRealTimers();
  }
});

it('forwards a link pointer press without starting a second route prefetch', () => {
  const onPointerDown = jest.fn();
  render(<LinkWithStatus href="/grid" prefetch onPointerDown={onPointerDown}>Grid</LinkWithStatus>);
  pointer(screen.getByRole('link'), 'pointerdown', 'touch');
  expect(onPointerDown).toHaveBeenCalledTimes(1);
  expect(mockPrefetch).not.toHaveBeenCalled();
});

it('prefetches for sustained hover or keyboard focus without warming taps', () => {
  jest.useFakeTimers();
  const view = render(
    <MediaLink photo={{ id: 'next' } as Media} prefetch={false} prefetchOnIntent>
      Next media
    </MediaLink>,
  );
  const link = screen.getByRole('link');
  const matches = jest.spyOn(link, 'matches');
  const settleHover = () => act(() => { jest.advanceTimersByTime(120); });
  try {
    pointer(link, 'pointerover', 'touch');
    pointer(link, 'pointerdown', 'touch');
    pointer(link, 'pointercancel', 'touch');
    matches.mockReturnValueOnce(false);
    fireEvent.focus(link);
    settleHover();
    expect(mockPrefetch).not.toHaveBeenCalled();

    pointer(link, 'pointerover', 'mouse');
    pointer(link, 'pointerout', 'mouse');
    settleHover();
    expect(mockPrefetch).not.toHaveBeenCalled();

    pointer(link, 'pointerover', 'mouse');
    fireEvent.click(link);
    settleHover();
    expect(mockPrefetch).not.toHaveBeenCalled();
    expect(mockRememberMediaScrollPosition).toHaveBeenCalledWith('next', link);

    pointer(link, 'pointerout', 'mouse');
    pointer(link, 'pointerover', 'mouse');
    settleHover();
    expect(mockPrefetch.mock.calls).toEqual([['/media/next']]);
    mockPrefetch.mockClear();

    pointer(link, 'pointerout', 'mouse');
    pointer(link, 'pointerover', 'mouse');
    matches.mockReturnValueOnce(true);
    fireEvent.focus(link);
    settleHover();
    expect(mockPrefetch.mock.calls).toEqual([['/media/next']]);
  } finally {
    matches.mockRestore();
    view.unmount();
    jest.useRealTimers();
  }
});

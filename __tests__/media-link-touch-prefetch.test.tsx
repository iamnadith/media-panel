import { fireEvent, render, screen } from '@testing-library/react';
import LinkWithStatus from '@/components/LinkWithStatus';
import MediaLink from '@/media/MediaLink';
import type { Media } from '@/media';

const mockPrefetch = jest.fn();
const mockRememberMediaScrollPosition = jest.fn();

jest.mock('next/navigation', () => ({ useRouter: () => ({ prefetch: mockPrefetch }) }));
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ prefetch: _prefetch, onNavigate, ...props }: React.ComponentProps<'a'> & {
    prefetch?: boolean
    onNavigate?: () => void
  }) => <a {...props} onClick={event => { event.preventDefault(); onNavigate?.(); }} />,
  useLinkStatus: () => ({ pending: false }),
}));
jest.mock('../src/app/AppState', () => ({ useAppState: () => ({}) }));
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

it('forwards a link pointer press without starting a second route prefetch', () => {
  const onPointerDown = jest.fn();
  render(<LinkWithStatus href="/grid" prefetch onPointerDown={onPointerDown}>Grid</LinkWithStatus>);
  pointer(screen.getByRole('link'), 'pointerdown', 'touch');
  expect(onPointerDown).toHaveBeenCalledTimes(1);
  expect(mockPrefetch).not.toHaveBeenCalled();
});

it('keeps hover and focus prefetching without fetching during touch scroll', () => {
  render(<MediaLink photo={{ id: 'next' } as Media} prefetch={false} prefetchOnIntent>Next media</MediaLink>);
  const link = screen.getByRole('link');
  pointer(link, 'pointerover', 'touch');
  pointer(link, 'pointerdown', 'touch');
  pointer(link, 'pointercancel', 'touch');
  expect(mockPrefetch).not.toHaveBeenCalled();

  pointer(link, 'pointerover', 'mouse');
  expect(mockPrefetch).toHaveBeenCalledWith('/media/next');
  mockPrefetch.mockClear();
  fireEvent.focus(link);
  expect(mockPrefetch).toHaveBeenCalledWith('/media/next');
  fireEvent.click(link);
  expect(mockRememberMediaScrollPosition).toHaveBeenCalledWith('next', link);
});

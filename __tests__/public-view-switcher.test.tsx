import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import AppViewSwitcher, { type SwitcherSelection } from '@/app/AppViewSwitcher';
import NavClient from '@/app/NavClient';
import useStickyNav from '@/app/useStickyNav';
import { DETAIL_NAVIGATION_START_EVENT } from '@/media/detail-navigation-status';

const mockNavigate = jest.fn();
const mockPrefetch = jest.fn();
const mockBack = jest.fn();
const mockSetIsCommandKOpen = jest.fn();
const mockSetIsWideGrid = jest.fn();
const mockInvalidateSwr = jest.fn();
const mockSelectOrderedSort = jest.fn(async (_path: string) => {});
let mockPathname = '/search';
let mockPending = false;
let mockProfile: {
  email?: string
  eagerEmail?: string
  image?: string
  identityPending?: boolean
} = {};

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ prefetch: mockPrefetch, back: mockBack }),
}));
jest.mock('next/link', () => ({
  __esModule: true,
  default: function Link({
    children, href, ref, onPointerEnter, onFocus, onNavigate, 'aria-label': label,
    tabIndex,
  }: ComponentProps<'a'> & { onNavigate?: (event: { preventDefault: () => void }) => void }) {
    return <a
      href={href}
      ref={ref}
      aria-label={label}
      tabIndex={tabIndex}
      onPointerEnter={onPointerEnter}
      onFocus={onFocus}
      onClick={event => {
        event.preventDefault();
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) { return; }
        let cancelled = false;
        onNavigate?.({ preventDefault: () => { cancelled = true; } });
        if (!cancelled) { mockNavigate(href); }
      }}
    >
      {children}
    </a>;
  },
  useLinkStatus: () => ({ pending: mockPending }),
}));
jest.mock('../src/tag', () => ({ TAG_PRIVATE: 'private' }));
jest.mock('../src/app/AppState', () => ({
  useAppState: () => ({
    shouldRespondToKeyboardCommands: true,
    setIsCommandKOpen: mockSetIsCommandKOpen,
    setIsWideGrid: mockSetIsWideGrid,
    invalidateSwr: mockInvalidateSwr,
    isAccountIdentityPending: mockProfile.identityPending,
    isUserSignedIn: Boolean(mockProfile.email),
    isUserSignedInEager: Boolean(mockProfile.eagerEmail),
    userEmail: mockProfile.email,
    userEmailEager: mockProfile.eagerEmail,
    userProfileImageUrl: mockProfile.image,
  }),
}));
jest.mock('../src/app/config', () => ({
  getBaseUrl: () => 'https://media.example',
  GRID_HOMEPAGE_ENABLED: false,
  NAV_SORT_CONTROL: 'toggle',
  SHOW_KEYBOARD_SHORTCUT_TOOLTIPS: false,
  USER_DEFAULT_SORT_BY: 'takenAt',
  USER_DEFAULT_SORT_WITH_PRIORITY: false,
}));
jest.mock('../src/admin/AdminAppMenu', () => () => null);
jest.mock('../src/toast', () => ({ toastWarning: jest.fn() }));
jest.mock('../src/media/sort/SortMenu', () => () => null);
jest.mock('../src/media/sort/shuffle-actions', () => ({
  selectOrderedSortAction: (path: string) => mockSelectOrderedSort(path),
}));
jest.mock('../src/auth/actions', () => ({
  setMediaSortPreferenceAction: jest.fn(),
}));

function renderSwitcher(currentSelection?: SwitcherSelection) {
  return render(<AppViewSwitcher
    currentSelection={currentSelection}
    animate={false}
    isAdminMenuOpen={false}
    setIsAdminMenuOpen={jest.fn()}
  />);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPathname = '/search';
  mockPending = false;
  mockProfile = {};
  window.history.replaceState(null, '', '/');
});

it('labels the gallery links and provides a focusable Search button', () => {
  renderSwitcher();

  expect(screen.getByRole('link', { name: 'Full' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Grid' })).toBeTruthy();
  const search = screen.getByRole('button', { name: 'Search' });
  act(() => { search.focus(); });
  expect(document.activeElement).toBe(search);
  fireEvent.click(search);
  expect(mockSetIsCommandKOpen).toHaveBeenCalledWith(true);
  expect(document.activeElement).toBe(search);
});

it('opens Back for a real in-app entry and closes it without replacing the current feed', async () => {
  mockPathname = '/full';
  history.replaceState(null, '', '/full');
  const original = Object.getOwnPropertyDescriptor(window, 'navigation');
  const navigation = Object.assign(new EventTarget(), {
    currentEntry: { index: 0 },
    entries: () => [{ url: location.origin + '/grid' }, { url: location.href }],
  });
  Object.defineProperty(window, 'navigation', { configurable: true, value: navigation });
  const nav = <NavClient navTitle="Media" animate />;
  const view = render(nav);
  const wrapper = view.container.querySelector('.site-header-back')!;
  const header = view.container.querySelector('[data-site-header]')!;
  const cancelOutgoingWork = jest.fn();
  window.addEventListener(DETAIL_NAVIGATION_START_EVENT, cancelOutgoingWork);
  const changeEntry = (index: number) => act(async () => {
    navigation.currentEntry.index = index;
    navigation.dispatchEvent(new Event('currententrychange'));
  });
  try {
    expect(header.parentElement?.classList.contains('site-header-enter')).toBe(true);
    expect(screen.queryByRole('link', { name: 'Go back' })).toBeNull();
    const back = wrapper.querySelector('a')!;
    await changeEntry(1);
    expect(screen.getByRole('link', { name: 'Go back' })).toBe(back);
    expect(back.getAttribute('href')).toBe('/grid');
    fireEvent.click(back, { ctrlKey: true });
    expect(cancelOutgoingWork).not.toHaveBeenCalled();
    fireEvent.click(back);
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(cancelOutgoingWork).toHaveBeenCalledTimes(1);
    expect(cancelOutgoingWork.mock.invocationCallOrder[0]).toBeLessThan(
      mockBack.mock.invocationCallOrder[0],
    );
    expect(mockNavigate).not.toHaveBeenCalled();
    await changeEntry(0);
    expect(wrapper.getAttribute('data-open')).toBe('false');
    expect(wrapper.hasAttribute('inert')).toBe(true);
    expect(back.getAttribute('tabindex')).toBe('-1');
    expect(view.container.querySelector('[data-site-header]')).toBe(header);
    fireEvent.click(back);
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(cancelOutgoingWork).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener(DETAIL_NAVIGATION_START_EVENT, cancelOutgoingWork);
    view.unmount();
    if (original) { Object.defineProperty(window, 'navigation', original); }
    else { Reflect.deleteProperty(window, 'navigation'); }
  }
});

it('uses one account icon and reveals the profile photo only after loading', () => {
  mockProfile = { identityPending: true };
  const view = render(<NavClient navTitle="Media" animate />);
  const avatar = screen.getByRole('button', { name: 'Sign in menu' });
  const slot = avatar.querySelector('.site-header-avatar-slot')!;
  expect(slot.childElementCount).toBe(0);
  expect(avatar.dataset.avatarReady).toBe('false');

  mockProfile = { identityPending: true, eagerEmail: 'fixture@example.test' };
  view.rerender(<NavClient navTitle="Media" animate />);
  expect(slot.childElementCount).toBe(0);
  expect(avatar.dataset.avatarReady).toBe('false');

  mockProfile = { identityPending: false };
  view.rerender(<NavClient navTitle="Media" animate />);
  expect(slot.childElementCount).toBe(1);
  expect(slot.querySelector('svg.site-header-avatar-icon')?.getAttribute('width')).toBe('17');
  expect(avatar.dataset.avatarReady).toBe('true');

  mockProfile = { email: 'fixture@example.test', image: '/avatar-one.jpg' };
  view.rerender(<NavClient navTitle="Media" animate />);
  expect(screen.getByRole('button', { name: 'Profile menu' })).toBe(avatar);
  expect(slot.querySelector('svg')).toBeNull();
  expect(avatar.dataset.avatarReady).toBe('false');
  const photo = avatar.querySelector('img')!;
  expect(photo.classList.contains('opacity-0')).toBe(true);
  expect(photo.parentElement?.classList.contains('bg-dim')).toBe(false);
  fireEvent.load(photo);
  expect(avatar.dataset.avatarReady).toBe('true');
  expect(photo.classList.contains('site-header-avatar-icon')).toBe(true);
  expect(photo.classList.contains('opacity-0')).toBe(false);

  mockProfile = { ...mockProfile, image: '/avatar-two.jpg' };
  view.rerender(<NavClient navTitle="Media" animate />);
  const replacement = avatar.querySelector('img')!;
  expect(replacement.classList.contains('opacity-0')).toBe(true);
  expect(avatar.dataset.avatarReady).toBe('false');
  fireEvent.error(replacement);
  expect(slot.querySelector('img')).toBeNull();
  expect(slot.querySelectorAll('svg')).toHaveLength(1);
  expect(avatar.dataset.avatarReady).toBe('true');
});

it('warms the matching Shuffle view on mouse intent without navigating', () => {
  mockPathname = '/grid/shuffle';
  renderSwitcher('grid');
  const full = screen.getByRole('link', { name: 'Full' });
  expect(mockPrefetch).not.toHaveBeenCalled();
  fireEvent(full, Object.assign(new Event('pointerover', { bubbles: true }), {
    pointerType: 'mouse',
  }));

  expect(mockPrefetch).toHaveBeenCalledWith('/full/shuffle');
  expect(mockNavigate).not.toHaveBeenCalled();
});

it('pauses the outgoing feed for a view switch in the same tab', () => {
  mockPathname = '/grid';
  const leaving = jest.fn();
  window.addEventListener(DETAIL_NAVIGATION_START_EVENT, leaving);
  try {
    renderSwitcher('grid');
    const full = screen.getByRole('link', { name: 'Full' });
    fireEvent.click(full, { ctrlKey: true });
    expect(leaving).not.toHaveBeenCalled();
    fireEvent.click(full);
    expect(leaving).toHaveBeenCalledTimes(1);
    expect(leaving.mock.invocationCallOrder[0]).toBeLessThan(
      mockNavigate.mock.invocationCallOrder[0],
    );
  } finally {
    window.removeEventListener(DETAIL_NAVIGATION_START_EVENT, leaving);
  }
});

it('keeps cached feed pages when visiting a different sort', () => {
  mockPathname = '/grid/taken-at/descending';
  const props = { animate: false, isAdminMenuOpen: false, setIsAdminMenuOpen: jest.fn() };
  const view = render(<AppViewSwitcher {...props} currentSelection="grid" />);
  mockPathname = '/grid/uploaded-at/ascending';
  view.rerender(<AppViewSwitcher {...props} currentSelection="grid" />);
  expect(screen.getByRole('link', { name: 'Full' }).getAttribute('href'))
    .toBe('/full');
  expect(mockInvalidateSwr).not.toHaveBeenCalled();
});

it.each([['full', 'Grid'], ['grid', 'Full']] as const)(
  'shows the destination spinner only while switching from %s to %s', (view, destination) => {
    jest.useFakeTimers();
    mockPathname = `/${view}`;
    mockPending = true;
    const switcher = renderSwitcher(view);
    try {
      const link = screen.getByRole('link', { name: destination });
      act(() => { jest.runOnlyPendingTimers(); });
      expect(link.querySelector('.animate-rotate-pulse')).toBeTruthy();
      mockPending = false;
      switcher.rerender(<AppViewSwitcher currentSelection={view}
        animate={false} isAdminMenuOpen={false} setIsAdminMenuOpen={jest.fn()} />);
      act(() => { jest.runOnlyPendingTimers(); });
      expect(link.querySelector('.animate-rotate-pulse')).toBeNull();
    } finally {
      switcher.unmount();
      jest.useRealTimers();
    }
  },
);

it('keeps browser Find shortcuts available without switching views', () => {
  renderSwitcher();

  fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
  fireEvent.keyDown(window, { key: 'g', ctrlKey: true });
  expect(mockNavigate).not.toHaveBeenCalled();

  fireEvent.keyDown(window, { key: 'f' });
  fireEvent.keyDown(window, { key: 'g' });
  expect(mockNavigate).toHaveBeenCalledTimes(2);
});

it('gives the active grid control a focusable button role', () => {
  renderSwitcher('grid');

  const grid = screen.getByRole('button', { name: 'Grid' });
  act(() => { grid.focus(); });
  expect(document.activeElement).toBe(grid);
  fireEvent.keyDown(window, { key: 'g', ctrlKey: true });
  expect(mockSetIsWideGrid).not.toHaveBeenCalled();
});

it.each([false, true])('animates a visible card without rescanning the feed (card node replaced: %s)', replaceCard => {
  const media = render(<div data-media-grid-layout="grouped">
    <div data-media-grid-layout-group="">
      <div data-testid="motion-card" data-media-smart-preview-card="" data-preview-id="visible" />
    </div>
  </div>);
  const card = media.getByTestId('motion-card');
  const measureGroup = jest.fn(() => new DOMRect(0, 0, 400, 400));
  card.parentElement!.getBoundingClientRect = measureGroup;
  let switched = false;
  card.getBoundingClientRect = () => new DOMRect(switched ? 100 : 0, 60, 100, 80);
  const cancel = jest.fn();
  const animate = jest.fn(() => ({ cancel, finished: Promise.resolve() }));
  card.animate = animate as unknown as HTMLElement['animate'];
  mockSetIsWideGrid.mockImplementationOnce(() => {
    switched = true;
    if (replaceCard) {
      const replacement = card.cloneNode() as HTMLElement;
      replacement.getBoundingClientRect = card.getBoundingClientRect;
      replacement.animate = card.animate;
      card.replaceWith(replacement);
    }
  });
  const matchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn() }),
  });
  const query = jest.spyOn(document, 'querySelectorAll');
  const switcher = renderSwitcher('grid');
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Grid' }));
    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate.mock.calls[0]).toEqual([
      expect.arrayContaining([expect.objectContaining({ transform: expect.stringContaining('-100px') })]),
      expect.objectContaining({ duration: 360 }),
    ]);
    expect(measureGroup).toHaveBeenCalledTimes(1);
    expect(query).not.toHaveBeenCalledWith('[data-media-smart-preview-card][data-preview-id]');
  } finally {
    query.mockRestore();
    switcher.unmount();
    media.unmount();
    if (matchMedia) { Object.defineProperty(window, 'matchMedia', matchMedia); }
    else { Reflect.deleteProperty(window, 'matchMedia'); }
  }
});

it('keeps unavailable sort controls inert and changes sort through the clean feed action', async () => {
  const { container, unmount } = renderSwitcher();
  const hiddenSort = container.querySelector('button[aria-label^="View "]');
  expect(hiddenSort?.closest('[inert]')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /view (newest|oldest)/i })).toBeNull();

  unmount();
  mockPathname = '/full';
  renderSwitcher('full');
  const sort = screen.getByRole('button', { name: /view (newest|oldest)/i });
  expect(sort.closest('[inert]')).toBeNull();
  await act(async () => { fireEvent.click(sort); });
  expect(mockSelectOrderedSort).toHaveBeenCalledWith('/full/taken-at/ascending');
});

it.each([
  ['/grid/shuffle', 'grid', 'Full', '/full/shuffle'],
  ['/full/shuffle', 'full', 'Grid', '/grid/shuffle'],
  ['/media-id', undefined, 'Grid', '/grid/shuffle'],
] as const)('preserves Shuffle across header navigation from %s', (pathname, selection, name, href) => {
  mockPathname = pathname;
  window.history.replaceState(null, '', selection ? pathname : `${pathname}?sort=shuffle`);
  renderSwitcher(selection);

  fireEvent.click(screen.getByRole('link', { name }));
  expect(mockNavigate).toHaveBeenCalledWith(href);
  expect(screen.queryByRole('link', { name: /view (newest|oldest)/i })).toBeNull();
});

it('reveals the hidden sticky navigation when a control receives focus', () => {
  const nav = document.createElement('nav');
  const ref = { current: nav };
  Object.defineProperty(nav, 'clientHeight', { value: 60 });
  const scrollY = jest.replaceProperty(window, 'scrollY', 0);
  try {
    const { result } = renderHook(() => useStickyNav(ref));
    scrollY.replaceValue(240);
    fireEvent.scroll(window);

    const classes = result.current.classNameStickyNav.split(' ');
    expect(classes).toContain('translate-y-[-100%]');
    expect(classes).toContain('focus-within:translate-y-0');
  } finally {
    scrollY.restore();
  }
});

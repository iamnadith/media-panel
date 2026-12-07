'use client';

import { clsx } from 'clsx/lite';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import AppGrid from '../components/AppGrid';
import AppViewSwitcher, { SwitcherSelection } from '@/app/AppViewSwitcher';
import {
  PATH_ROOT,
  PATH_ADMIN_MEDIA,
  getCanonicalAdminMediaPath,
  PATH_FAVORITES,
  PATH_PROFILE,
  isPathAdmin,
  isPathFull,
  isPathGrid,
  isPathProtected,
  isPathSignIn,
} from '@/app/path';
import {
  GRID_HOMEPAGE_ENABLED,
  NAV_CAPTION,
} from './config';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import useStickyNav from './useStickyNav';
import { useAppState } from '@/app/AppState';
import UserAvatar from '@/components/UserAvatar';
import IconSignOut from '@/components/icons/IconSignOut';
import {
  IoChevronDown,
  IoArrowBack,
  IoChevronUp,
  IoHeartOutline,
  IoPersonOutline,
} from 'react-icons/io5';
import { FiUser } from 'react-icons/fi';
import LinkWithStatus from '@/components/LinkWithStatus';
import Spinner from '@/components/Spinner';
import type { ReactNode } from 'react';
import { getHeaderBackHref, subscribeToHeaderBackChanges } from '@/utility/back-navigation';
import { announceMediaNavigationStart } from '@/media/detail-navigation-status';

const NAV_HEIGHT_CLASS = NAV_CAPTION
  ? 'min-h-[4rem] sm:min-h-[5rem]'
  : 'min-h-[4rem]';
const BACK_TAP_MOVE_TOLERANCE_PX = 8;

export default function NavClient({
  navTitle,
  navCaption,
  animate,
  user,
}: {
  navTitle: string
  navCaption?: string
  animate: boolean
  user?: {
    name?: string
    email?: string
    profileImageUrl?: string
  }
}) {
  const ref = useRef<HTMLElement>(null);
  const backPress = useRef<{ id: number, x: number, y: number } | undefined>(undefined);
  const [activeAvatarAction, setActiveAvatarAction] = useState<string>();
  const isSigningOut = activeAvatarAction === 'sign-out';

  const pathname = usePathname();
  const router = useRouter();
  const showNav = !isPathSignIn(pathname) && pathname !== '/verify-login';
  const hasAdminBreadcrumb = /^\/admin\/(?:[^/]+\/[^/]+\/edit|uploads\/[^/]+|(?:media|photos)\/updates)\/?$/.test(pathname);
  const backHref = useSyncExternalStore(
    subscribeToHeaderBackChanges, getHeaderBackHref, () => undefined,
  );
  const showBack = Boolean(backHref) && !hasAdminBreadcrumb;

  const {
    hasLoadedWithAnimations,
    isUserSignedIn,
    isUserSignedInEager,
    isCheckingAuth,
    isAccountIdentityPending,
    userEmail,
    userEmailEager,
    userName,
    userProfileImageUrl,
    signOutAndRefresh,
  } = useAppState();

  const {
    classNameStickyContainer,
    classNameStickyNav,
    isNavVisible,
  } = useStickyNav(ref, !isPathAdmin(pathname));

  const renderLink = (
    text: string,
    linkOrAction: string | (() => void),
  ) =>
    typeof linkOrAction === 'string'
      ? <Link href={linkOrAction}>{text}</Link>
      : <button onClick={linkOrAction} type="button">{text}</button>;

  const hasHydratedUser = Boolean(
    userEmail || userEmailEager || userName || userProfileImageUrl,
  );
  const hydratedUser = hasHydratedUser
    ? {
        name: userName,
        email: userEmail || userEmailEager,
        profileImageUrl: userProfileImageUrl,
      }
    : undefined;
  const effectiveUser = (
    !isCheckingAuth && !isUserSignedIn && !hasHydratedUser
  ) ? undefined : user ?? hydratedUser;
  const isSignedIn = Boolean(effectiveUser?.email || effectiveUser?.name);
  const avatarLabel = effectiveUser?.name || effectiveUser?.email || 'Sign in';
  const avatarUrl = isSignedIn ? effectiveUser?.profileImageUrl : undefined;
  const [avatarImage, setAvatarImage] = useState<{ url: string, loaded: boolean }>();
  const imageState = avatarUrl && avatarImage?.url === avatarUrl ? avatarImage : undefined;
  const showAvatarPhoto = Boolean(avatarUrl) && imageState?.loaded !== false;
  const showAvatarIcon = !showAvatarPhoto &&
    (Boolean(user) || !isAccountIdentityPending) &&
    (isSignedIn || !isUserSignedInEager);
  const avatarReady = showAvatarIcon || Boolean(imageState?.loaded);
  const [isAvatarMenuOpen, setIsAvatarMenuOpen] = useState(false);
  const [isAdminMenuOpen, setIsAdminMenuOpen] = useState(false);
  useEffect(() => {
    // The menu stays visible for its selected spinner until navigation lands.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsAvatarMenuOpen(false);
    setActiveAvatarAction(undefined);
  }, [pathname]);
  const renderAvatarMenuLink = (
    href: string,
    label: string,
    icon: ReactNode,
  ) => <DropdownMenu.Item
    asChild
    disabled={Boolean(activeAvatarAction) && activeAvatarAction !== href}
    onSelect={event => event.preventDefault()}
  >
    <LinkWithStatus
      href={href}
      flickerThreshold={0}
      onClick={() => {
        if (pathname === href) {
          setIsAvatarMenuOpen(false);
        } else {
          setActiveAvatarAction(href);
        }
      }}
      aria-busy={activeAvatarAction === href}
      className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm hover:bg-dim"
    >
      {({ isLoading }) => <>
        <span className="flex size-4 items-center justify-center">
          {activeAvatarAction === href || isLoading
            ? <Spinner size={14} color="dim" />
            : icon}
        </span>
        <span className="grow">{label}</span>
      </>}
    </LinkWithStatus>
  </DropdownMenu.Item>;

  const avatarDropdown = <DropdownMenu.Root
    open={isAvatarMenuOpen}
    onOpenChange={isOpen => {
      setIsAvatarMenuOpen(isOpen);
      if (isOpen) { setIsAdminMenuOpen(false); }
      if (!isOpen && !isSigningOut) { setActiveAvatarAction(undefined); }
    }}
  >
    <DropdownMenu.Trigger asChild>
      <button
        type="button"
        className={clsx(
          'site-header-avatar relative flex h-7 shrink-0 items-center justify-start gap-1 overflow-hidden rounded-full pl-0 pr-1.5',
          'border-0 py-0 text-main hover:text-main shadow-none',
          'focus:outline-none',
          'transition-colors duration-150',
          isAvatarMenuOpen && avatarReady ? 'bg-dim' : 'bg-transparent',
        )}
        title={avatarLabel}
        data-avatar-ready={avatarReady}
        aria-label={isSignedIn ? 'Profile menu' : 'Sign in menu'}
      >
        <span
          className="site-header-avatar-slot flex size-7 shrink-0 items-center justify-center"
        >
          {showAvatarPhoto
            ? <UserAvatar
              name={effectiveUser?.name}
              email={effectiveUser?.email}
              profileImageUrl={avatarUrl}
              sizeClass="size-7"
              textClassName="text-[10px]"
              showInitialsFallback={false}
              borderless
              revealOnLoad
              onImageStateChange={setAvatarImage}
            />
            : showAvatarIcon && <FiUser aria-hidden="true" size={17} strokeWidth={1.6}
              className="site-header-avatar-icon text-dim" />}
        </span>
        <span
          className="site-header-avatar-chevron block h-[13px] shrink-0 overflow-hidden text-dim"
        >
          <span
            className="site-header-avatar-directions flex flex-col"
            data-open={isAvatarMenuOpen}
          >
            <IoChevronDown aria-hidden="true" size={13} className="shrink-0" />
            <IoChevronUp aria-hidden="true" size={13} className="shrink-0" />
          </span>
        </span>
      </button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        align="start"
        sideOffset={10}
        className={clsx(
          'z-50 min-w-56 overflow-hidden rounded-xl border border-medium bg-main p-1.5',
          'shadow-xl shadow-black/10 dark:shadow-black/30',
          'origin-[var(--radix-dropdown-menu-content-transform-origin)]',
          'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
          'data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95',
          'duration-150',
        )}
      >
        {isSignedIn
          ? <>
            <DropdownMenu.Label className="flex items-center gap-2.5 px-2.5 py-2">
              <UserAvatar
                name={effectiveUser?.name}
                email={effectiveUser?.email}
                profileImageUrl={effectiveUser?.profileImageUrl}
                sizeClass="size-9"
                textClassName="text-xs"
                showInitialsFallback
                borderless
              />
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">
                  {effectiveUser?.name || 'Account'}
                </span>
                <span className="block truncate text-xs text-dim">
                  {effectiveUser?.email}
                </span>
              </span>
            </DropdownMenu.Label>
            <DropdownMenu.Separator className="my-1 h-px bg-medium" />
            {renderAvatarMenuLink(
              PATH_FAVORITES,
              'Favorites',
              <IoHeartOutline aria-hidden="true" size={16} className="text-dim" />,
            )}
            {renderAvatarMenuLink(
              PATH_PROFILE,
              'Profile',
              <IoPersonOutline aria-hidden="true" size={16} className="text-dim" />,
            )}
            <DropdownMenu.Separator className="my-1 h-px bg-medium" />
            <DropdownMenu.Item
              asChild
              onSelect={event => event.preventDefault()}
            >
              <button
                type="button"
                disabled={Boolean(activeAvatarAction)}
                aria-busy={isSigningOut}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-red-500 hover:bg-red-500/10"
                onClick={async () => {
                  setActiveAvatarAction('sign-out');
                  if (await signOutAndRefresh?.()) { setIsAvatarMenuOpen(false); }
                  setActiveAvatarAction(undefined);
                }}
              >
                <span className="flex size-4 items-center justify-center">
                  {isSigningOut
                    ? <Spinner size={14} color="dim" />
                    : <IconSignOut aria-hidden="true" size={16} />}
                </span>
                <span>Sign out</span>
              </button>
            </DropdownMenu.Item>
          </>
          : renderAvatarMenuLink(
            '/sign-in',
            'Sign in',
            <IoPersonOutline aria-hidden="true" size={16} className="text-dim" />,
          )}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>;

  const switcherSelectionForPath = (): SwitcherSelection | undefined => {
    if (pathname === PATH_ROOT) {
      return GRID_HOMEPAGE_ENABLED ? 'grid' : 'full';
    } else if (isPathGrid(pathname)) {
      return 'grid';
    } else if (isPathFull(pathname)) {
      return 'full';
    } else if (isPathProtected(pathname)) {
      return 'admin';
    }
  };

  return (
    <AppGrid
      className={classNameStickyContainer}
      classNameMain='pointer-events-auto'
      contentMain={
        <div>{showNav && <div className={clsx(
          animate && !isPathAdmin(pathname) && !hasLoadedWithAnimations && 'site-header-enter',
        )}>
            <nav
              ref={ref}
              data-site-header
              className={clsx(
                'w-full flex items-center bg-main',
                NAV_HEIGHT_CLASS,
                // Enlarge nav to ensure it fully masks underlying content
                'md:w-[calc(100%+8px)] md:translate-x-[-4px] md:px-[4px]',
                classNameStickyNav,
              )}>
              <div className="site-header-back" data-open={showBack}
                inert={!showBack} aria-hidden={showBack ? undefined : true}>
                <div className="flex min-w-0 overflow-hidden">
                  <Link
                    href={backHref ?? PATH_ROOT}
                    onPointerDown={event => {
                      if (!showBack || !event.isPrimary || event.button !== 0 ||
                          event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) { return; }
                      // The nav can move between press and release while its
                      // sticky and Back transitions settle. Keep a tap aimed
                      // at the link and let the browser dispatch the click.
                      const { clientX, clientY, currentTarget, pointerId } = event;
                      currentTarget.setPointerCapture?.(pointerId);
                      backPress.current = { id: pointerId, x: clientX, y: clientY };
                    }}
                    onPointerMove={event => {
                      const press = backPress.current;
                      if (press?.id !== event.pointerId ||
                          Math.hypot(event.clientX - press.x, event.clientY - press.y) <=
                            BACK_TAP_MOVE_TOLERANCE_PX) { return; }
                      backPress.current = undefined;
                      if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
                        event.currentTarget.releasePointerCapture(event.pointerId);
                      }
                    }}
                    onLostPointerCapture={event => {
                      if (backPress.current?.id === event.pointerId) {
                        backPress.current = undefined;
                      }
                    }}
                    onNavigate={event => {
                      event.preventDefault();
                      if (showBack && getHeaderBackHref()) {
                        announceMediaNavigationStart();
                        router.back();
                      }
                    }}
                    prefetch={false}
                    aria-label="Go back"
                    title="Go back"
                    tabIndex={showBack ? undefined : -1}
                    className="mr-1 inline-flex size-8 shrink-0 items-center justify-center rounded hover:bg-dim"
                  >
                    <IoArrowBack aria-hidden="true" size={18} />
                  </Link>
                </div>
              </div>
              <AppViewSwitcher
                currentSelection={switcherSelectionForPath()}
                className="translate-x-[-1px]"
                animate={hasLoadedWithAnimations && isNavVisible}
                accessoryAfter={avatarDropdown}
                isAdminMenuOpen={isAdminMenuOpen}
                setIsAdminMenuOpen={isOpen => {
                  setIsAdminMenuOpen(isOpen);
                  if (isOpen) { setIsAvatarMenuOpen(false); }
                }}
              />
              <div className={clsx(
                'grow text-right min-w-0',
                'translate-y-[-1px]',
              )}>
                <div className="truncate overflow-hidden select-none">
                  {renderLink(navTitle, PATH_ROOT)}
                </div>
                {navCaption &&
                  <div className={clsx(
                    'hidden sm:block truncate overflow-hidden',
                    'leading-tight text-dim',
                  )}>
                    {navCaption}
                  </div>}
              </div>
            </nav>
        </div>}</div>
      }
    />
  );
};

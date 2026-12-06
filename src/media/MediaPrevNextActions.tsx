'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Media,
  downloadFileNameForMedia,
} from '@/media';
import { MediaSetCategory } from '../category';
import MediaLink from './MediaLink';
import { pathForAdminMediaEdit } from '@/app/path';
import { useAppState } from '@/app/AppState';
import { AnimationConfig } from '@/components/AnimateItems';
import { clsx } from 'clsx/lite';
import { FiChevronLeft, FiChevronRight } from 'react-icons/fi';
import useNavigateOrRunActionWithToast
  from '@/components/useNavigateOrRunActionWithToast';
import {
  deleteMediaAction,
  syncMediaAction,
  togglePrivateMediaAction,
} from './actions';
import Tooltip from '@/components/Tooltip';
import {
  ALLOW_PUBLIC_DOWNLOADS,
  SHOW_KEYBOARD_SHORTCUT_TOOLTIPS,
} from '@/app/config';
import { downloadFileFromBrowser } from '@/utility/url';
import useKeydownHandler from '@/utility/useKeydownHandler';
import { KEY_COMMANDS } from './key-commands';
import { syncMediaConfirmText } from '@/admin/confirm';
import { useAppText } from '@/i18n/state/client';
import usePersonalFavorite from '@/auth/usePersonalFavorite';
import { usePathname, useRouter } from 'next/navigation';
import type { SortBy } from './sort';
import Spinner from '@/components/Spinner';
import {
  announceDetailNavigationStart,
  DETAIL_NAVIGATION_GRACE_MS,
  DETAIL_NAVIGATION_START_EVENT,
  type DetailNavigationDirection,
} from './detail-navigation-status';
import { getAdjacentMediaNavigation, type AdjacentMediaNavigation } from './detail-navigation';
import { returnToMediaFeed } from './feed-route';
import { markMediaDeletionCompleted } from './deletion-feed-sync';
import { monitorMediaDeletion } from '@/admin/deletion-progress';

const ANIMATION_LEFT: AnimationConfig = { type: 'left', duration: 0.3 };
const ANIMATION_RIGHT: AnimationConfig = { type: 'right', duration: 0.3 };

export default function MediaPrevNextActions({
  photo,
  photos = [],
  navigation,
  deferredNavigation,
  className,
  hasAiTextGeneration,
  sortBy,
  shuffleSeed,
  query,
  ...categories
}: {
  photo?: Media
  photos?: Media[]
  navigation?: AdjacentMediaNavigation
  deferredNavigation?: Promise<AdjacentMediaNavigation>
  className?: string
  hasAiTextGeneration: boolean
  sortBy?: SortBy
  shuffleSeed?: string
  query?: string
} & MediaSetCategory) {
  const {
    canDelete,
    canEdit,
    confirmDialog,
    setNextMediaAnimation,
    isUserSignedIn,
  } = useAppState();

  const appText = useAppText();
  const pathname = usePathname();
  const router = useRouter();
  const [resolvedNavigation, setResolvedNavigation] = useState<{
    source: Promise<AdjacentMediaNavigation>
    value: AdjacentMediaNavigation
  }>();
  useEffect(() => {
    if (!deferredNavigation) { return; }
    let active = true;
    void deferredNavigation.then(value => {
      if (active) { setResolvedNavigation({ source: deferredNavigation, value }); }
    }, () => undefined);
    return () => { active = false; };
  }, [deferredNavigation]);
  const [loadingNavigation, setLoadingNavigation] = useState<{
    photoId?: string
    direction: DetailNavigationDirection
  }>();
  const loadingDirection = loadingNavigation &&
    loadingNavigation.photoId === photo?.id
    ? loadingNavigation.direction
    : undefined;

  useEffect(() => {
    let resetTimer: number | undefined;
    const onNavigationStart = (event: Event) => {
      const direction = (event as CustomEvent<DetailNavigationDirection | null>).detail;
      window.clearTimeout(resetTimer);
      if (!direction) {
        setLoadingNavigation(undefined);
        return;
      }
      setLoadingNavigation({
        photoId: photo?.id,
        direction,
      });
      // A cancelled or failed route change can leave this header mounted.
      // Clear its busy indicator when the same grace period as the previews ends.
      resetTimer = window.setTimeout(() => setLoadingNavigation(undefined), DETAIL_NAVIGATION_GRACE_MS);
    };
    window.addEventListener(DETAIL_NAVIGATION_START_EVENT, onNavigationStart);
    return () => {
      window.removeEventListener(DETAIL_NAVIGATION_START_EVENT, onNavigationStart);
      window.clearTimeout(resetTimer);
    };
  }, [photo?.id]);

  const photoTitle = photo
    ? photo.title
      ? `'${photo.title}'`
      : appText.photo.photo.toLocaleLowerCase()
    : undefined;
  const downloadUrl = photo?.url;
  const downloadFileName = photo
    ? downloadFileNameForMedia(photo)
    : undefined;

  const {
    isFavorite: isPersonalFavorite,
    toggle: toggleFavorite,
  } = usePersonalFavorite(photo?.id);

  const toggleHidden = useCallback(() => {
    if (photo?.id) { return togglePrivateMediaAction(photo.id); }
  }, [photo]);

  const navigateToMediaEdit = useNavigateOrRunActionWithToast({
    pathOrAction: photo
      ? () => pathForAdminMediaEdit(
        photo,
        `${pathname}${window.location.search}`,
      )
      : undefined,
    toastMessage: `Editing ${photoTitle} ...`,
  });

  const hideMedia = useNavigateOrRunActionWithToast({
    pathOrAction: toggleHidden,
    toastMessage: `Hiding ${photoTitle} ...`,
  });

  const unhideMedia = useNavigateOrRunActionWithToast({
    pathOrAction: toggleHidden,
    toastMessage: `Unhiding ${photoTitle} ...`,
  });

  const syncMedia = useNavigateOrRunActionWithToast({
    pathOrAction: useCallback(() => {
      if (photo?.id) { return syncMediaAction(photo.id); }
    }, [photo]),
    toastMessage: `Syncing ${photoTitle} ...`,
  });

  const deleteMedia = useNavigateOrRunActionWithToast({
    pathOrAction: useCallback(() => {
      if (photo?.id && photo.url) {
        return deleteMediaAction(photo.id, photo.url).then(() => {
          void monitorMediaDeletion(
            [photo.id],
            `"${photo.title || photo.id}" deleted`,
            markMediaDeletionCompleted,
          );
          returnToMediaFeed(router);
        });
      }
    }, [photo, router]),
    toastMessage: `Queueing ${photoTitle} for deletion ...`,
  });

  const refPrevious = useRef<HTMLAnchorElement | null>(null);
  const refNext = useRef<HTMLAnchorElement | null>(null);

  const { previous, next } = (resolvedNavigation && resolvedNavigation.source === deferredNavigation
    ? resolvedNavigation.value : navigation) ??
    (photo ? getAdjacentMediaNavigation(photo, photos, { sortBy, shuffleSeed, query, ...categories }) : {});
  const pathPrevious = previous?.href;
  const pathNext = next?.href;

  const onKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.shiftKey) { return; }
    if (e.metaKey) {
      switch (e.key.toUpperCase()) {
        case KEY_COMMANDS.delete[1]:
          if (canDelete) {
            deleteMedia();
          }
          break;
      }
    } else {
      switch (e.key.toUpperCase()) {
      // Public commands
        case KEY_COMMANDS.prev[0]:
        case KEY_COMMANDS.prev[1]:
          if (pathPrevious) {
            setNextMediaAnimation?.(ANIMATION_RIGHT);
            refPrevious.current?.click();
          }
          break;
        case KEY_COMMANDS.next[0]:
        case KEY_COMMANDS.next[1]:
          if (pathNext) {
            setNextMediaAnimation?.(ANIMATION_LEFT);
            refNext.current?.click();
          }
          break;
          // Admin commands
        case KEY_COMMANDS.edit:
          if (canEdit) {
            navigateToMediaEdit();
          }
          break;
        case KEY_COMMANDS.favorite:
          if (isUserSignedIn && photo && !isPersonalFavorite) {
            void toggleFavorite();
          }
          break;
        case KEY_COMMANDS.unfavorite:
          if (isUserSignedIn && photo && isPersonalFavorite) {
            void toggleFavorite();
          }
          break;
        case KEY_COMMANDS.togglePrivate:
          if (canEdit && photo) {
            if (photo.hidden) {
              unhideMedia();
            } else {
              hideMedia();
            }
          }
          break;
        case KEY_COMMANDS.download:
          if (
            (isUserSignedIn || ALLOW_PUBLIC_DOWNLOADS) &&
          downloadUrl &&
          downloadFileName
          ) {
            downloadFileFromBrowser(downloadUrl, downloadFileName);
          }
          break;
        case KEY_COMMANDS.sync:
          if (canEdit && photo) {
            void confirmDialog?.({
              description: syncMediaConfirmText(photo, hasAiTextGeneration),
              confirmLabel: 'Sync',
              tone: 'danger',
            }).then(didConfirm => {
              if (didConfirm) {
                syncMedia();
              }
            });
          }
          break;
      };
    }
  }, [
    setNextMediaAnimation,
    pathPrevious,
    pathNext,
    isUserSignedIn,
    canDelete,
    canEdit,
    navigateToMediaEdit,
    photo,
    isPersonalFavorite,
    toggleFavorite,
    hideMedia,
    unhideMedia,
    downloadUrl,
    downloadFileName,
    syncMedia,
    deleteMedia,
    hasAiTextGeneration,
    confirmDialog,
  ]);
  useKeydownHandler({ onKeyDown });

  return (
    <div className={clsx(
      'flex items-center',
      className,
    )}>
      <div className={clsx(
        'h-4',
        'flex gap-2 select-none',
        // Fixes alignment issue when switching from chevrons to text
        'items-center sm:items-start',
        '*:select-none',
      )}>
        <Tooltip {...SHOW_KEYBOARD_SHORTCUT_TOOLTIPS && {
          content: appText.nav.prev,
          keyCommand: KEY_COMMANDS.prev[0],
        }}>
          <MediaLink
            ref={refPrevious}
            destination={previous}
            nextMediaAnimation={ANIMATION_RIGHT}
            scroll={false}
            rememberAnchor={false}
            loaderType="badge"
            prefetch={false}
            prefetchOnIntent
            onNavigateStart={() => announceDetailNavigationStart('previous')}
          >
            {loadingDirection === 'previous'
              ? <Spinner size={16} color="dim" />
              : <>
                <FiChevronLeft className="sm:hidden text-[1.1rem]" />
                <span className="hidden sm:inline-block uppercase">
                  {appText.nav.prevShort}
                </span>
              </>}
          </MediaLink>
        </Tooltip>
        <span className="text-extra-extra-dim">
          /
        </span>
        <Tooltip {...SHOW_KEYBOARD_SHORTCUT_TOOLTIPS && {
          content: appText.nav.next,
          keyCommand: KEY_COMMANDS.next[0],
        }}>
          <MediaLink
            ref={refNext}
            destination={next}
            nextMediaAnimation={ANIMATION_LEFT}
            scroll={false}
            rememberAnchor={false}
            loaderType="badge"
            prefetch={false}
            prefetchOnIntent
            onNavigateStart={() => announceDetailNavigationStart('next')}
          >
            {loadingDirection === 'next'
              ? <Spinner size={16} color="dim" />
              : <>
                <FiChevronRight className="sm:hidden text-[1.1rem]" />
                <span className="hidden sm:inline-block uppercase">
                  {appText.nav.nextShort}
                </span>
              </>}
          </MediaLink>
        </Tooltip>
      </div>
    </div>
  );
};

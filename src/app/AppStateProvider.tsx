'use client';

import {
  useState,
  useEffect,
  ReactNode,
  useCallback,
  useMemo,
  useRef,
} from 'react';
import { AppMediaStateContext, AppStateContext, type AppMediaState } from '../app/AppState';
import { AppControlStateContext, type AppControlState } from './AppControlState';
import { createMediaNavigationAnimation } from './media-navigation-animation';
import useMediaDisplayPreferences from '@/media/useMediaDisplayPreferences';
import { hasCapability, isUserRole } from '@/auth/permissions';
import { signOutAction } from '@/auth/actions';
import type { Session } from 'next-auth';
import useSWR, { useSWRConfig } from 'swr';
import {
  HIGH_DENSITY_GRID,
  IS_DEVELOPMENT,
  MATTE_MEDIA,
  SHOW_ZOOM_CONTROLS,
} from '@/app/config';
import { ShareModalProps } from '@/share';
import { storeTimezoneCookie } from '@/utility/timezone';
import { AdminData, getAdminDataAction } from '@/admin/actions';
import {
  storeAuthEmailCookie,
  clearAuthEmailCookie,
  getAuthEmailCookie,
} from '@/auth';
import { useRouter, usePathname } from 'next/navigation';
import { isPathProtected, isPathSignIn, PATH_ROOT } from '@/app/path';
import {
  INITIAL_UPLOAD_STATE,
  shouldPruneWorkerQueuedClientUpload,
  UploadState,
} from '@/admin/upload';
import { RecipeProps } from '@/recipe';
import { toastSuccess, toastWarning } from '@/toast';
import {
  canKeyBePurged,
  canKeyBePurgedAndRevalidated,
  SWR_KEYS,
  SWRKey,
} from '@/swr';
import useSupportsHover from '@/utility/useSupportsHover';
import ConfirmModal from '@/components/ConfirmModal';
import { ImageFallbackDebugContext } from '@/components/image/ImageFallbackDebugContext';
import { ConfirmDialogOptions } from './AppState';

const getInitialUploadState = (): UploadState => INITIAL_UPLOAD_STATE;

async function fetchAuthState(): Promise<Session | null> {
  const response = await fetch('/api/auth/state');
  if (!response.ok) { throw new Error('Could not load session'); }
  return response.json();
}

export default function AppStateProvider({
  children,
  areAdminDebugToolsEnabled,
  initialAuth,
}: {
  children: ReactNode
  areAdminDebugToolsEnabled?: boolean
  initialAuth?: Session | null
}) {
  const router = useRouter();

  const pathname = usePathname();

  // CORE
  const [hasLoadedWithAnimations, setHasLoadedWithAnimations] =
    useState(false);
  const [mediaNavigationAnimation] = useState(createMediaNavigationAnimation);
  const [shouldRespondToKeyboardCommands, setShouldRespondToKeyboardCommands] =
    useState(true);
  // ENVIRONMENT
  const [timezone, setTimezone] = useState<string>();
  const supportsHover = useSupportsHover();
  // MODAL
  const [isCommandKOpen, setIsCommandKOpen] =
    useState(false);
  const [shareModalProps, setShareModalProps] =
    useState<ShareModalProps>();
  const [recipeModalProps, setRecipeModalProps] =
    useState<RecipeProps>();
  const [confirmDialogState, setConfirmDialogState] = useState<{
    options: ConfirmDialogOptions
    resolve: (result: boolean) => void
  }>();
  // AUTH
  const [userEmail, setUserEmail] =
    useState<string | undefined>(initialAuth?.user?.status === 'active'
      ? initialAuth.user.email ?? undefined
      : undefined);
  const [userEmailEager, setUserEmailEager] =
    useState<string | undefined>(initialAuth?.user?.status === 'active'
      ? initialAuth.user.email ?? undefined
      : undefined);
  const isUserSignedIn = Boolean(userEmail);
  const isUserSignedInEager = Boolean(userEmailEager);
  // ADMIN
  const [adminUpdateTimes, setAdminUpdateTimes] =
    useState<Date[]>([]);
  const [shouldLoadAdminData, setShouldLoadAdminData] = useState(false);
  // UPLOAD
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [uploadState, _setUploadState] = useState(getInitialUploadState);
  // DEBUG
  const [isGridHighDensity, setIsGridHighDensity] =
    useState(HIGH_DENSITY_GRID);
  const [areZoomControlsShown, setAreZoomControlsShown] =
    useState(SHOW_ZOOM_CONTROLS);
  const [areMediaMatted, setAreMediaMatted] =
    useState(MATTE_MEDIA);
  const [shouldDebugImageFallbacks, setShouldDebugImageFallbacks] =
    useState(false);
  const [shouldShowBaselineGrid, setShouldShowBaselineGrid] =
    useState(false);
  const [shouldDebugInsights, setShouldDebugInsights] =
    useState(IS_DEVELOPMENT);
  const [shouldDebugRecipeOverlays, setShouldDebugRecipeOverlays] =
    useState(false);

  useEffect(() => {
    storeTimezoneCookie();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUserEmailEager(getAuthEmailCookie());
    // Capture backup timezone on client
    setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    const timeout = setTimeout(() => {
      setHasLoadedWithAnimations(true);
    }, 1000);
    return () => {
      clearTimeout(timeout);
    };
  }, []);

  const { mutate } = useSWRConfig();
  const invalidateSwr = useCallback((key?: SWRKey, revalidate?: boolean) => {
    if (key) {
      // Mutate specific key
      mutate((k: string) => k?.startsWith(key), undefined, { revalidate });
    } else {
      // Mutate all keys that can be purged
      mutate(canKeyBePurged, undefined, { revalidate: false });
      mutate(canKeyBePurgedAndRevalidated, undefined, { revalidate: true });
    }
  }, [mutate]);

  const {
    data: auth,
    error: authError,
    isLoading: isCheckingAuth,
  } = useSWR(SWR_KEYS.GET_AUTH, fetchAuthState, {
    fallbackData: initialAuth,
    revalidateOnMount: initialAuth === undefined,
  });
  const { isWideGrid, setIsWideGrid, videoPreviewMode, setVideoPreviewMode } =
    useMediaDisplayPreferences(
      auth?.user?.twoFactorPending ? undefined : auth?.user?.id,
      auth?.user?.mediaDisplayPreferences,
    );
  const previousPathnameRef = useRef(pathname);
  useEffect(() => {
    const previousPathname = previousPathnameRef.current;
    previousPathnameRef.current = pathname;
    if (!isPathSignIn(previousPathname) || isPathSignIn(pathname)) {
      return;
    }

    // Auth.js sets the session cookie during the sign-in server action, but
    // App Router can preserve this root layout across the redirect. Revalidate
    // the client auth state and refresh the layout once so admin controls do
    // not remain hidden until the user manually reloads the page.
    void mutate(SWR_KEYS.GET_AUTH).then(currentAuth => {
      if (currentAuth?.user?.status === 'active') {
        router.refresh();
      }
    });
  }, [mutate, pathname, router]);
  const userRole = auth?.user?.status === 'active' &&
      isUserRole(auth.user.role)
    ? auth.user.role
    : undefined;
  const userName = auth?.user?.status === 'active'
    ? auth.user.name ?? undefined
    : undefined;
  const userProfileImageUrl = auth?.user?.status === 'active'
    ? auth.user.image ?? undefined
    : undefined;
  const isAccountIdentityPending = (auth === undefined && !authError) ||
    Boolean(auth?.user?.status === 'active' && auth.user.email && !userEmail);
  useEffect(() => {
    if (auth === null || authError) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setUserEmail(undefined);
      setUserEmailEager(undefined);
      clearAuthEmailCookie();
    } else {
      setUserEmail(auth?.user?.email ?? undefined);
    }
  }, [auth, authError]);

  const {
    data: adminData,
    mutate: refreshAdminData,
    isLoading: isLoadingAdminData,
  } = useSWR(
    isUserSignedIn && shouldLoadAdminData ? SWR_KEYS.GET_ADMIN_DATA : null,
    getAdminDataAction,
    {
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      dedupingInterval: 60_000,
      keepPreviousData: true,
    },
  );
  const updateAdminData = useCallback(
    (updatedData: Partial<AdminData>) => {
      if (adminData) {
        refreshAdminData({
          ...adminData,
          ...updatedData,
        });
      }
    }, [adminData, refreshAdminData]);

  useEffect(() => {
    if (userEmail) {
      storeAuthEmailCookie(userEmail);
    }
  }, [userEmail]);

  const registerAdminUpdate = useCallback(() => {
    setShouldLoadAdminData(true);
    setAdminUpdateTimes(updates => [...updates, new Date()]);
    void refreshAdminData();
  }, [refreshAdminData]);

  const signOutAndRefresh = useCallback(async () => {
    try {
      await signOutAction();
    } catch {
      toastWarning('Could not sign out. Please try again.');
      return false;
    }
    setUserEmail(undefined);
    setUserEmailEager(undefined);
    clearAuthEmailCookie();
    void mutate(SWR_KEYS.GET_AUTH, null, { revalidate: false });
    void mutate(SWR_KEYS.GET_ADMIN_DATA, undefined, { revalidate: false });
    if (isPathProtected(pathname)) {
      router.replace(PATH_ROOT);
    } else {
      toastSuccess('Signed out');
      router.refresh();
    }
    return true;
  }, [mutate, router, pathname]);

  const closeConfirmDialog = useCallback((result: boolean) => {
    setConfirmDialogState(current => {
      current?.resolve(result);
      return undefined;
    });
  }, []);

  const confirmDialog = useCallback((
    options: string | ConfirmDialogOptions,
  ) => new Promise<boolean>(resolve => {
    setConfirmDialogState(current => {
      current?.resolve(false);
      return {
        options: typeof options === 'string'
          ? { description: options, tone: 'danger' }
          : options,
        resolve,
      };
    });
  }), []);

  // Returns false when upload is cancelled
  const startUpload = useCallback(() => new Promise<boolean>(resolve => {
    if (uploadInputRef.current) {
      uploadInputRef.current.value = '';
      uploadInputRef.current.oninput = () => resolve(true);
      uploadInputRef.current.oncancel = () => resolve(false);
      uploadInputRef.current.click();
    } else {
      resolve(false);
    }
  })
  , []);
  const setUploadState = useCallback((
    uploadState:
      Partial<UploadState> |
      ((uploadState: UploadState) => Partial<UploadState>),
  ) => {
    _setUploadState(prev => ({
      ...prev,
      ...(typeof uploadState === 'function'
        ? uploadState(prev)
        : uploadState),
    }));
  }, []);
  const resetUploadState = useCallback(() => {
    _setUploadState(INITIAL_UPLOAD_STATE);
  }, []);

  useEffect(() => {
    const pruneFinishedWorkerQueuedUploads = () => {
      _setUploadState(current => {
        const prunedUploads = current.clientUploads.filter(upload =>
          !shouldPruneWorkerQueuedClientUpload(upload),
        );
        if (prunedUploads.length === current.clientUploads.length) {
          return current;
        }

        const prunedUrls = new Set(
          current.clientUploads
            .filter(upload => shouldPruneWorkerQueuedClientUpload(upload))
            .map(upload => upload.uploadedUrl)
            .filter((url): url is string => Boolean(url)),
        );
        const nextMetadata = { ...current.uploadMetadataByUrl };
        prunedUrls.forEach(url => {
          delete nextMetadata[url];
        });

        return {
          ...current,
          clientUploads: prunedUploads,
          uploadMetadataByUrl: nextMetadata,
          isUploading: prunedUploads.some(upload =>
            upload.status === 'queued' ||
            upload.status === 'uploading' ||
            upload.status === 'processing'),
        };
      });
    };

    pruneFinishedWorkerQueuedUploads();
    const interval = window.setInterval(
      pruneFinishedWorkerQueuedUploads,
      60_000,
    );
    return () => window.clearInterval(interval);
  }, []);

  // Feed cards subscribe to this value to avoid rerendering on modal,
  // upload and other app updates that do not change their presentation.
  const favoritesPreloadEmail = auth === undefined && !authError ? userEmailEager : undefined;
  const appMediaState = useMemo<AppMediaState>(() => ({
    hasLoadedWithAnimations,
    timezone,
    videoPreviewMode,
    isGridHighDensity,
    isWideGrid,
    areZoomControlsShown,
    areMediaMatted,
    shouldDebugRecipeOverlays,
    isUserSignedIn,
    userEmail,
    favoritesPreloadEmail,
    setNextMediaAnimation: mediaNavigationAnimation.set,
    setShouldRespondToKeyboardCommands,
    setShareModalProps,
  }), [
    hasLoadedWithAnimations, timezone, videoPreviewMode, isGridHighDensity, isWideGrid,
    areZoomControlsShown, areMediaMatted, shouldDebugRecipeOverlays, isUserSignedIn,
    userEmail, favoritesPreloadEmail, mediaNavigationAnimation,
    setShouldRespondToKeyboardCommands, setShareModalProps,
  ]);
  const appControlState = useMemo<AppControlState>(() => ({
    supportsHover,
    confirmDialog,
  }), [supportsHover, confirmDialog]);

  return (
    <AppStateContext.Provider
      value={{
        // CORE
        hasLoadedWithAnimations,
        invalidateSwr,
        mediaNavigationAnimation,
        setNextMediaAnimation: mediaNavigationAnimation.set,
        shouldRespondToKeyboardCommands,
        setShouldRespondToKeyboardCommands,
        // ENVIRONMENT
        timezone,
        supportsHover,
        videoPreviewMode,
        setVideoPreviewMode,
        // MODAL
        isCommandKOpen,
        setIsCommandKOpen,
        shareModalProps,
        setShareModalProps,
        recipeModalProps,
        setRecipeModalProps,
        confirmDialog,
        // AUTH
        isCheckingAuth,
        isAccountIdentityPending,
        userEmail,
        userEmailEager,
        userName,
        userProfileImageUrl,
        setUserEmail,
        isUserSignedIn,
        isUserSignedInEager,
        userRole,
        canEdit: hasCapability(userRole, 'edit'),
        canUpload: hasCapability(userRole, 'upload'),
        canDelete: hasCapability(userRole, 'delete'),
        canManageUsers: hasCapability(userRole, 'manage-users'),
        canManageConfiguration: hasCapability(
          userRole,
          'manage-configuration',
        ),
        signOutAndRefresh,
        // ADMIN
        adminUpdateTimes,
        registerAdminUpdate,
        ...adminData,
        hasAdminData: Boolean(adminData),
        isLoadingAdminData,
        setShouldLoadAdminData,
        refreshAdminData,
        updateAdminData,
        // UPLOAD
        uploadInputRef,
        startUpload,
        uploadState,
        setUploadState,
        resetUploadState,
        // DEBUG
        areAdminDebugToolsEnabled,
        isGridHighDensity,
        setIsGridHighDensity,
        isWideGrid,
        setIsWideGrid,
        areZoomControlsShown,
        setAreZoomControlsShown,
        areMediaMatted,
        setAreMediaMatted,
        shouldDebugImageFallbacks,
        setShouldDebugImageFallbacks,
        shouldShowBaselineGrid,
        setShouldShowBaselineGrid,
        shouldDebugInsights,
        setShouldDebugInsights,
        shouldDebugRecipeOverlays,
        setShouldDebugRecipeOverlays,
      }}
    >
      <AppControlStateContext value={appControlState}>
        <ImageFallbackDebugContext value={shouldDebugImageFallbacks}>
          <AppMediaStateContext value={appMediaState}>
            {children}
          </AppMediaStateContext>
          {confirmDialogState &&
            <ConfirmModal
              options={confirmDialogState.options}
              onCancel={() => closeConfirmDialog(false)}
              onConfirm={() => closeConfirmDialog(true)}
            />}
        </ImageFallbackDebugContext>
      </AppControlStateContext>
    </AppStateContext.Provider>
  );
};

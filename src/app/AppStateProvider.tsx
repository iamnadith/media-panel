'use client';

import {
  useState,
  useEffect,
  ReactNode,
  useCallback,
  useRef,
} from 'react';
import { AppStateContext } from '../app/AppState';
import { AnimationConfig } from '@/components/AnimateItems';
import { getAuthAction } from '@/auth/actions';
import useSWR, { useSWRConfig } from 'swr';
import {
  HIGH_DENSITY_GRID,
  IS_DEVELOPMENT,
  IS_PRODUCTION,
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
import { isPathProtected, PATH_ROOT } from '@/app/path';
import { INITIAL_UPLOAD_STATE, UploadState } from '@/admin/upload';
import { RecipeProps } from '@/recipe';
import { nanoid } from 'nanoid';
import { toastSuccess } from '@/toast';
import { getCountsForCategoriesCachedAction } from '@/category/actions';
import {
  canKeyBePurged,
  canKeyBePurgedAndRevalidated,
  SWR_KEYS,
  SWRKey,
} from '@/swr';
import { warmRedisAction } from './actions';
import useSupportsHover from '@/utility/useSupportsHover';
import ConfirmModal from '@/components/ConfirmModal';
import { ConfirmDialogOptions } from './AppState';

const CLIENT_UPLOADS_STORAGE_KEY = 'admin:clientUploads';
const UPLOAD_METADATA_STORAGE_KEY = 'admin:uploadMetadataByUrl';
const WIDE_GRID_STORAGE_KEY = 'app:wide-grid';
const CLIENT_UPLOAD_STATE_TTL_MS = 24 * 60 * 60 * 1000;

const shouldPersistClientUpload = (
  upload: UploadState['clientUploads'][number],
) =>
  upload.status === 'queued' || upload.status === 'uploading';

const isClientUploadFresh = (
  upload: UploadState['clientUploads'][number],
  now = Date.now(),
) => {
  const lastActivityAt = upload.updatedAt ?? upload.createdAt;
  return now - lastActivityAt < CLIENT_UPLOAD_STATE_TTL_MS;
};

const normalizePersistentClientUpload = (
  upload: UploadState['clientUploads'][number],
): UploadState['clientUploads'][number] => ({
  ...upload,
  updatedAt: upload.updatedAt ?? upload.createdAt,
  retryCount: upload.retryCount ?? 0,
  previewUrl: upload.uploadedUrl
    ? upload.previewUrl
    : `client-upload:${upload.id}`,
});

const getPersistentClientUploads = (): UploadState['clientUploads'] => {
  if (typeof window === 'undefined') { return []; }
  try {
    const stored = window.localStorage.getItem(CLIENT_UPLOADS_STORAGE_KEY);
    if (!stored) { return []; }
    const now = Date.now();
    return (JSON.parse(stored) as UploadState['clientUploads'])
      .filter(shouldPersistClientUpload)
      .filter(upload => isClientUploadFresh(upload, now))
      .map(normalizePersistentClientUpload);
  } catch {
    return [];
  }
};

const getPersistentUploadMetadata = (
  clientUploads: UploadState['clientUploads'],
): UploadState['uploadMetadataByUrl'] => {
  if (typeof window === 'undefined') { return {}; }
  try {
    const stored = window.localStorage.getItem(UPLOAD_METADATA_STORAGE_KEY);
    if (!stored) { return {}; }
    const parsed = JSON.parse(stored) as UploadState['uploadMetadataByUrl'];
    const activeUploadedUrls = new Set(
      clientUploads
        .map(upload => upload.uploadedUrl)
        .filter((url): url is string => Boolean(url)),
    );
    return Object.fromEntries(
      Object.entries(parsed).filter(([url]) => activeUploadedUrls.has(url)),
    );
  } catch {
    return {};
  }
};

const getInitialUploadState = (): UploadState => {
  const clientUploads = getPersistentClientUploads();
  const uploadMetadataByUrl = getPersistentUploadMetadata(clientUploads);
  if (
    clientUploads.length === 0 &&
    Object.keys(uploadMetadataByUrl).length === 0
  ) {
    return INITIAL_UPLOAD_STATE;
  }
  return {
    ...INITIAL_UPLOAD_STATE,
    clientUploads,
    uploadMetadataByUrl,
    isUploading: clientUploads.some(({ status }) =>
      status === 'queued' || status === 'uploading'),
  };
};

const getInitialWideGridState = () => {
  if (typeof window === 'undefined') { return false; }
  try {
    return window.localStorage.getItem(WIDE_GRID_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};

export default function AppStateProvider({
  children,
  areAdminDebugToolsEnabled,
}: {
  children: ReactNode
  areAdminDebugToolsEnabled?: boolean
}) {
  const router = useRouter();

  const pathname = usePathname();

  // CORE
  const [hasLoadedWithAnimations, setHasLoadedWithAnimations] =
    useState(false);
  const [nextMediaAnimation, _setNextMediaAnimation] =
    useState<AnimationConfig>();
  const [nextMediaAnimationId, setNextMediaAnimationId] =
    useState<string>();
  const setNextMediaAnimation = useCallback((animation?: AnimationConfig) => {
    _setNextMediaAnimation(animation);
    setNextMediaAnimationId(undefined);
  }, []);
  const getNextMediaAnimationId = useCallback(() => {
    const id = nanoid();
    setNextMediaAnimationId(id);
    return id;
  }, []);
  const clearNextMediaAnimation = useCallback((id?: string) => {
    if (id === nextMediaAnimationId) {
      setNextMediaAnimation(undefined);
      setNextMediaAnimationId(undefined);
    }
  }, [nextMediaAnimationId, setNextMediaAnimation]);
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
    useState<string>();
  const [userEmailEager, setUserEmailEager] =
    useState<string>();
  const isUserSignedIn = Boolean(userEmail);
  const isUserSignedInEager = Boolean(userEmailEager);
  // ADMIN
  const [adminUpdateTimes, setAdminUpdateTimes] =
    useState<Date[]>([]);
  // UPLOAD
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [uploadState, _setUploadState] = useState(getInitialUploadState);
  // DEBUG
  const [isGridHighDensity, setIsGridHighDensity] =
    useState(HIGH_DENSITY_GRID);
  const [isWideGrid, setIsWideGrid] = useState(getInitialWideGridState);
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
    if (IS_PRODUCTION) { warmRedisAction(); }
    const timeout = setTimeout(() => {
      setHasLoadedWithAnimations(true);
    }, 1000);
    return () => clearTimeout(timeout);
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

  const { data: categoriesWithCounts } = useSWR(
    SWR_KEYS.GET_COUNTS_FOR_CATEGORIES,
    getCountsForCategoriesCachedAction,
  );

  const {
    data: auth,
    error: authError,
    isLoading: isCheckingAuth,
  } = useSWR(SWR_KEYS.GET_AUTH, getAuthAction);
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
    isUserSignedIn ? SWR_KEYS.GET_ADMIN_DATA : null,
    getAdminDataAction,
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
    setAdminUpdateTimes(updates => [...updates, new Date()]);
    void refreshAdminData();
  }, [refreshAdminData]);

  const clearAuthStateAndRedirectIfNecessary = useCallback(() => {
    setUserEmail(undefined);
    setUserEmailEager(undefined);
    clearAuthEmailCookie();
    if (isPathProtected(pathname)) {
      router.push(PATH_ROOT);
    } else {
      toastSuccess('Signed out');
    }
  }, [router, pathname]);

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
    try {
      if (isWideGrid) {
        window.localStorage.setItem(WIDE_GRID_STORAGE_KEY, '1');
      } else {
        window.localStorage.removeItem(WIDE_GRID_STORAGE_KEY);
      }
    } catch {}
  }, [isWideGrid]);

  useEffect(() => {
    const persistentUploads = uploadState.clientUploads
      .filter(shouldPersistClientUpload)
      .filter(upload => isClientUploadFresh(upload))
      .map(normalizePersistentClientUpload);
    if (persistentUploads.length === 0) {
      window.localStorage.removeItem(CLIENT_UPLOADS_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(
      CLIENT_UPLOADS_STORAGE_KEY,
      JSON.stringify(persistentUploads),
    );
  }, [uploadState.clientUploads]);

  useEffect(() => {
    const activeUploadedUrls = new Set(
      uploadState.clientUploads
        .map(upload => upload.uploadedUrl)
        .filter((url): url is string => Boolean(url)),
    );
    const metadata = Object.fromEntries(
      Object.entries(uploadState.uploadMetadataByUrl).filter(([url]) =>
        activeUploadedUrls.has(url)),
    );
    if (Object.keys(metadata).length === 0) {
      window.localStorage.removeItem(UPLOAD_METADATA_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(
      UPLOAD_METADATA_STORAGE_KEY,
      JSON.stringify(metadata),
    );
  }, [uploadState.uploadMetadataByUrl]);

  return (
    <AppStateContext.Provider
      value={{
        // CORE
        hasLoadedWithAnimations,
        invalidateSwr,
        nextMediaAnimation,
        setNextMediaAnimation,
        getNextMediaAnimationId,
        clearNextMediaAnimation,
        shouldRespondToKeyboardCommands,
        setShouldRespondToKeyboardCommands,
        categoriesWithCounts,
        // ENVIRONMENT
        timezone,
        supportsHover,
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
        userEmail,
        userEmailEager,
        setUserEmail,
        isUserSignedIn,
        isUserSignedInEager,
        clearAuthStateAndRedirectIfNecessary,
        // ADMIN
        adminUpdateTimes,
        registerAdminUpdate,
        ...adminData,
        hasAdminData: Boolean(adminData),
        isLoadingAdminData,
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
      {children}
      {confirmDialogState &&
        <ConfirmModal
          options={confirmDialogState.options}
          onCancel={() => closeConfirmDialog(false)}
          onConfirm={() => closeConfirmDialog(true)}
        />}
    </AppStateContext.Provider>
  );
};

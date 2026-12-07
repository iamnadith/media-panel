'use client';

import {
  Media,
  altTextForMedia,
  doesMediaNeedBlurCompatibility,
  getDisplayTranscodeStatus,
  getMediaPosterUrl,
  getMediaAspectRatio,
  getMediaPreviewUrl,
  isVideoMedia,
  shouldShowCameraDataForMedia,
  shouldShowExifDataForMedia,
  shouldShowFilmDataForMedia,
  shouldShowLensDataForMedia,
  shouldShowRecipeDataForMedia,
  titleForMedia,
} from '.';
import AppGrid from '@/components/AppGrid';
import ImageLarge from '@/components/image/ImageLarge';
import { clsx } from 'clsx/lite';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { getFeedSortByFromPath } from './sort/path';
import type { SortBy } from './sort';
import { pathForFocalLength, pathForMedia } from '@/app/path';
import MediaTags from '@/tag/MediaTags';
import ShareButton from '@/share/ShareButton';
import DownloadButton from '@/components/DownloadButton';
import MediaCamera from '../camera/MediaCamera';
import { cameraFromMedia } from '@/camera';
import MediaFilm from '@/film/MediaFilm';
import { sortTagsArray } from '@/tag';
import DivDebugBaselineGrid from '@/components/DivDebugBaselineGrid';
import MediaLink from './MediaLink';
import {
  SHOULD_PREFETCH_ALL_LINKS,
  ALLOW_PUBLIC_DOWNLOADS,
  SHOW_TAKEN_AT_TIME,
  MATTE_COLOR,
  MATTE_COLOR_DARK,
} from '@/app/config';
import AdminMediaMenu from '@/admin/AdminMediaMenu';
import { RevalidateMedia } from './InfiniteMediaScroll';
import type { MediaSetCategory } from '../category';
import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  useEffect,
  TouchEvent,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { createPortal, flushSync, preconnect } from 'react-dom';
import useVisibility from '@/utility/useVisibility';
import { drivePosterOrigin, isGeneratedDrivePoster } from './media-poster-delivery';
import { forgetGridPoster, getRecentGridPoster, rememberGridPoster } from './recent-grid-posters';
import Spinner from '@/components/Spinner';
import MediaDate from './MediaDate';
import { useAppMediaState, type AppStateContextType } from '@/app/AppState';
import { LuExpand, LuPictureInPicture, LuCaptions, LuCaptionsOff, LuChevronDown, LuChevronUp } from 'react-icons/lu';
import LoaderButton from '@/components/primitives/LoaderButton';
import Tooltip from '@/components/Tooltip';
import ZoomControls, { ZoomControlsRef } from '@/components/image/ZoomControls';
import { AnimatePresence } from 'framer-motion';
import useRecipeOverlay from '../recipe/useRecipeOverlay';
import MediaRecipeOverlay from '@/recipe/MediaRecipeOverlay';
import MediaRecipe from '@/recipe/MediaRecipe';
import MediaLens from '@/lens/MediaLens';
import { lensFromMedia } from '@/lens';
import MaskedScroll from '@/components/MaskedScroll';
import { useAppText } from '@/i18n/state/client';
import { Album } from '@/album';
import { LuPlay } from 'react-icons/lu';
import { VideoPlaybackManager } from '@/utility/VideoPlaybackManager';
import MediaCategory from '@/category/MediaCategory';
import MediaStudio from '@/studio/MediaStudio';
import MediaPerformer from '@/performer/MediaPerformer';
import MediaContentType from '@/content-type/MediaContentType';
import useVideoPreviewLifecycle, {
  setFullVideoPlaybackActive,
  shouldSuspendVideoPreviews,
  usePriorityVideoPreviewAllowed,
} from './video-preview-lifecycle';
import useVideoPreviewRecovery from './useVideoPreviewRecovery';
import usePreviewSourceRecovery from './usePreviewSourceRecovery';
import {
  announceDetailNavigationStart, DETAIL_NAVIGATION_GRACE_MS, DETAIL_NAVIGATION_START_EVENT,
  getLastDetailNavigationDirection,
} from './detail-navigation-status';
import { releaseVideoElement } from './release-video-element';
import useMediaPreload from './useMediaPreload';
import { FULL_IMAGE_LOAD_AHEAD_VIEWPORTS } from './loading-policy';
import {
  getSubtitleProxyManifestUrl,
  parseSubtitleManifest,
  SubtitleTrack,
} from './subtitle-manifest';
import {
  getCompatibilityPlaybackUrl,
  isMatroskaPlaybackUrl,
  selectInitialVideoPlaybackUrl,
  selectRetryVideoPlaybackUrl,
} from './compatibility-playback';
import { suspendDetailPreviews } from './detail-video-playback';
import PersonalFavoriteButton from './PersonalFavoriteButton';
import PersonalFavoriteBadge from './PersonalFavoriteBadge';
import {
  useAdaptiveFullVideoPlayback,
  useFullVideoPlaybackWatchdog,
  type FullVideoTelemetry,
} from './full-video-playback';
import { getFreshFullVideoBridgeUrl, getFullVideoBridgeUrl } from './full-video-bridge';
import { rememberMediaScrollPosition } from './useMediaScrollRestoration';
import VideoZoomOverlay from './VideoZoomOverlay';

const SWIPE_NAVIGATION_DISTANCE = 50;
const SWIPE_NAVIGATION_VERTICAL_TOLERANCE = 70;
const SWIPE_NAVIGATION_LOCK_DISTANCE = 12;
const SWIPE_DISABLED_VIDEO_BOTTOM_HEIGHT = 96;
const SWIPE_DISABLED_VIDEO_BOTTOM_RATIO = 0.2;
const FULL_VIDEO_URL_TTL_MS = 5 * 60 * 60 * 1000;
const FULL_VIDEO_RENEWAL_LEAD_MS = 5 * 60 * 1000;
const FULL_VIDEO_SIGNING_TIMEOUT_MS = 15_000;
const SWIPE_ANIMATION_LEFT = { type: 'left' as const, duration: 0.3 };
const SWIPE_ANIMATION_RIGHT = { type: 'right' as const, duration: 0.3 };
const VIDEO_EXTENSION_TO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  qt: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  ts: 'video/mp2t',
  m2ts: 'video/mp2t',
  mts: 'video/mp2t',
  mpg: 'video/mpeg',
  mpeg: 'video/mpeg',
  wmv: 'video/x-ms-wmv',
  flv: 'video/x-flv',
  '3gp': 'video/3gpp',
  ogv: 'video/ogg',
};

async function fetchFullVideoDownloadHeaders(
  url: string,
  controller = new AbortController(),
  priority: RequestPriority = 'auto',
) {
  const timer = window.setTimeout(() => controller.abort(), FULL_VIDEO_SIGNING_TIMEOUT_MS);
  try {
    return await fetch(url, {
      method: 'HEAD',
      credentials: 'same-origin',
      cache: 'no-store',
      priority,
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

const getVideoMimeType = (extension?: string | null) => {
  if (!extension) { return undefined; }
  const normalized = extension.toLocaleLowerCase();
  return VIDEO_EXTENSION_TO_MIME[normalized] ?? undefined;
};

const getExtensionFromUrl = (url?: string | null) => {
  if (!url) { return undefined; }
  try {
    const { pathname } = new URL(url);
    const lastSegment = pathname.split('/').pop();
    if (!lastSegment) { return undefined; }
    const [, ext = ''] = lastSegment.split('.').slice(-2);
    return ext || undefined;
  } catch {
    const path = url.split('?')[0] ?? '';
    const segment = path.split('/').pop() ?? '';
    const parts = segment.split('.');
    return parts.length > 1 ? parts.pop() : undefined;
  }
};

const formatVideoDuration = (seconds?: number) => {
  if (seconds === undefined || Number.isNaN(seconds)) {
    return undefined;
  }
  const totalSeconds = Math.max(0, Math.round(seconds));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const segments = [
    hours > 0 ? hours.toString() : undefined,
    (hours > 0 || minutes > 0)
      ? minutes.toString().padStart(hours > 0 ? 2 : 1, '0')
      : undefined,
    secs.toString().padStart(hours > 0 || minutes > 0 ? 2 : 1, '0'),
  ].filter(Boolean) as string[];
  return segments.join(':');
};

const formatVideoLibraryLabel = (value?: string) =>
  value?.replaceAll('-', ' ');

let videoFrameRateFormatter: Intl.NumberFormat | undefined;
const formatVideoFrameRate = (frameRate: number) =>
  (videoFrameRateFormatter ??= new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  })).format(frameRate);

const getVideoLibraryLabels = (values: string[]) => values.map(value => ({
  value,
  label: formatVideoLibraryLabel(value) ?? value,
})).filter(({ label }) => Boolean(label));

function FullVideoLoadingStatus({ buffering }: { buffering: boolean }) {
  return (
    <div
      role="status"
      aria-label={buffering ? 'Buffering video' : 'Loading video'}
      className="pointer-events-none absolute inset-0 z-30 grid place-items-center"
    >
      <span aria-hidden="true" className="grid h-14 w-14 place-items-center rounded-full bg-black/60 text-white">
        <Spinner size={32} color="text" />
      </span>
    </div>
  );
}

function MediaPictureInPictureButton({ onClick }: { onClick: () => Promise<void> }) {
  const [canUsePiP, setCanUsePiP] = useState(false);
  useEffect(() => {
    // Probe browser capabilities after hydration without updating the media card.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCanUsePiP(VideoPlaybackManager.isPiPEnabled());
  }, []);
  if (!canUsePiP) { return null; }
  return <LoaderButton
    aria-label="Picture in Picture"
    tooltip="Picture in Picture"
    icon={<LuPictureInPicture size={15} />}
    onClick={onClick}
    styleAs="link"
    className="text-medium translate-y-[0.25px]"
  />;
}

type MediaLargeAppState = Pick<AppStateContextType,
  'videoPreviewMode' | 'areZoomControlsShown' | 'areMediaMatted' |
  'shouldDebugRecipeOverlays' | 'isUserSignedIn' | 'setNextMediaAnimation' |
  'setShouldRespondToKeyboardCommands'>;

export default function MediaLarge(
  props: Omit<ComponentProps<typeof MediaLargeContent>, keyof MediaLargeAppState>,
) {
  const pathname = usePathname();
  const {
    videoPreviewMode,
    areZoomControlsShown,
    areMediaMatted,
    shouldDebugRecipeOverlays,
    isUserSignedIn,
    setNextMediaAnimation,
    setShouldRespondToKeyboardCommands,
  } = useAppMediaState();

  // Full pages can have dozens of players mounted. Keep global menu, timezone
  // and upload updates out of the player subtree unless its inputs change.
  return <MediaLargeContent {...props} sortBy={props.sortBy ?? getFeedSortByFromPath(pathname)} {...{
    videoPreviewMode,
    areZoomControlsShown,
    areMediaMatted,
    shouldDebugRecipeOverlays,
    isUserSignedIn,
    setNextMediaAnimation,
    setShouldRespondToKeyboardCommands,
  }} />;
}

const MediaLargeContent = memo(function MediaLargeContent({
  photo,
  className,
  album,
  primaryTag,
  camera,
  lens,
  tag,
  category,
  studio,
  performer,
  contentType,
  film,
  recipe,
  focal,
  priority,
  initiallyLoadPreviewImage = false,
  prefetch = SHOULD_PREFETCH_ALL_LINKS,
  prefetchRelatedLinks = SHOULD_PREFETCH_ALL_LINKS,
  recent,
  year,
  revalidateMedia,
  showTitle = true,
  showTitleAsH1,
  showCamera = true,
  showLens = true,
  showFilm = true,
  showRecipe = true,
  showZoomControls: _showZoomControls = true,
  shouldZoomOnFKeydown = true,
  shouldShare = true,
  shouldShareRecents,
  shouldShareYear,
  shouldShareCamera,
  shouldShareLens,
  shouldShareAlbum,
  shouldShareTag,
  shouldShareFilm,
  shouldShareRecipe,
  shouldShareFocalLength,
  includeFavoriteInAdminMenu,
  onVisible,
  showAdminKeyCommands,
  swipePreviousPath,
  swipeNextPath,
  deferredSwipePaths,
  resolveOptimizedPlaybackUrl = true,
  preloadSubtitleManifest = false,
  broadcastDetailVideoPlayback = false,
  onMediaNavigate,
  mountPreviewOnlyWhenVisible = false,
  preloadFullVideoDownload = true,
  sortBy: feedSortBy,
  shuffleSeed,
  videoPreviewMode = 'smart',
  areZoomControlsShown,
  areMediaMatted,
  shouldDebugRecipeOverlays,
  isUserSignedIn,
  setNextMediaAnimation,
  setShouldRespondToKeyboardCommands,
}: {
  photo: Media
  className?: string
  album?: Album
  primaryTag?: string
  priority?: boolean
  initiallyLoadPreviewImage?: boolean
  prefetch?: boolean | null
  prefetchRelatedLinks?: boolean
  recent?: boolean
  year?: string
  revalidateMedia?: RevalidateMedia
  showTitle?: boolean
  showTitleAsH1?: boolean
  showCamera?: boolean
  showLens?: boolean
  showFilm?: boolean
  showRecipe?: boolean
  showZoomControls?: boolean
  shouldZoomOnFKeydown?: boolean
  shouldShare?: boolean
  shouldShareRecents?: boolean
  shouldShareYear?: boolean
  shouldShareCamera?: boolean
  shouldShareLens?: boolean
  shouldShareAlbum?: boolean
  shouldShareTag?: boolean
  shouldShareFilm?: boolean
  shouldShareRecipe?: boolean
  shouldShareFocalLength?: boolean
  includeFavoriteInAdminMenu?: boolean
  onVisible?: () => void
  showAdminKeyCommands?: boolean
  swipePreviousPath?: string
  swipeNextPath?: string
  deferredSwipePaths?: Promise<{ swipePreviousPath?: string, swipeNextPath?: string }>
  resolveOptimizedPlaybackUrl?: boolean
  preloadSubtitleManifest?: boolean
  broadcastDetailVideoPlayback?: boolean
  onMediaNavigate?: () => void
  mountPreviewOnlyWhenVisible?: boolean
  preloadFullVideoDownload?: boolean
  sortBy?: SortBy
  shuffleSeed?: string
} & Pick<MediaSetCategory, 'camera' | 'lens' | 'tag' | 'category' |
  'studio' | 'performer' | 'contentType' | 'film' | 'recipe' | 'focal'> & MediaLargeAppState) {
  const router = useRouter();
  const isVideo = isVideoMedia(photo);
  const ref = useRef<HTMLDivElement>(null);
  const refZoomControls = useRef<ZoomControlsRef>(null);
  const refMediaRecipe = useRef<HTMLDivElement>(null);
  const refMediaFilm = useRef<HTMLDivElement>(null);
  const swipeStartRef = useRef<{
    x: number
    y: number
    isHorizontal: boolean
    ignoreSwipe: boolean
  } | undefined>(undefined);
  const [isVideoZoomOpen, setIsVideoZoomOpen] = useState(false);
  const videoZoomTriggerRef = useRef<HTMLButtonElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const fullVideoRef = useRef<HTMLVideoElement>(null);
  const [hasDecodedPreviewFrame, setHasDecodedPreviewFrame] = useState(false);
  const [readyPreviewSrc, setReadyPreviewSrc] = useState<string>();
  const setPreviewVideoElementRef = useCallback((video: HTMLVideoElement | null) => {
    const previous = previewVideoRef.current;
    if (!video && previous) {
      queueMicrotask(() => {
        if (previewVideoRef.current !== previous) { releaseVideoElement(previous); }
      });
    }
    if (video) {
      video.defaultMuted = true;
      video.muted = true;
      if (video !== previous && video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        setHasDecodedPreviewFrame(false);
        setReadyPreviewSrc(undefined);
      }
    }
    previewVideoRef.current = video;
    if (!fullVideoRef.current) { videoRef.current = video; }
  }, []);
  const setFullVideoElementRef = useCallback((video: HTMLVideoElement | null) => {
    const previous = fullVideoRef.current;
    if (!video && previous) {
      queueMicrotask(() => {
        if (fullVideoRef.current !== previous) { releaseVideoElement(previous); }
      });
    }
    fullVideoRef.current = video;
    videoRef.current = video ?? previewVideoRef.current;
  }, []);
  const [isPageResuming, setIsPageResuming] = useState(false);
  const resumeImageTimer = useRef<number | undefined>(undefined);
  const [isFullVideoPlaying, setIsFullVideoPlaying] = useState(false);
  const [isPreparingFullVideo, setIsPreparingFullVideo] = useState(false);
  const [fullVideoDeliveryUrl, setFullVideoDeliveryUrl] = useState<string>();
  const [fullVideoDeliveryExpiresAt, setFullVideoDeliveryExpiresAt] =
    useState<number>();
  const retriedPlaybackUrls = useRef(new Set<string>());
  const fullVideoResumeTime = useRef(0);
  const fullVideoAttemptRef = useRef(0);
  const pendingRenewalResume = useRef<{
    attempt: number
    source: string
    time: number
    wasPlaying: boolean
  } | undefined>(undefined);
  const pipRequested = useRef(false);
  const [fullVideoRetryCount, setFullVideoRetryCount] = useState(0);
  const [needsManualFullVideoPlay, setNeedsManualFullVideoPlay] = useState(false);
  const [needsManualPiP, setNeedsManualPiP] = useState(false);
  const [isFullVideoBuffering, setIsFullVideoBuffering] = useState(false);
  const [isWaitingForMainVideo, setIsWaitingForMainVideo] = useState(false);
  const preparedFullVideoDownloads = useRef(new Map<string, {
    url: string
    expiresAt: number
  }>());
  const pendingFullVideoWarmups = useRef(new Map<string, AbortController>());
  const alternateWarmupTimer = useRef<number | undefined>(undefined);
  const deferDetailWarmupsUntil = useRef(0);
  const unavailableFullVideoWarmups = useRef(new Map<string, number>());
  const [isMainVideoActuallyPlaying, setIsMainVideoActuallyPlaying] =
    useState(false);
  const [isFullVideoFrameReady, setIsFullVideoFrameReady] = useState(false);
  const [hasFullVideoPlaybackError, setHasFullVideoPlaybackError] = useState(false);
  const [hasStartedMainVideoPlayback, setHasStartedMainVideoPlayback] =
    useState(false);
  const [startupPreviewSuppressed, setStartupPreviewSuppressed] = useState(false);
  const isStartingFullVideo = isFullVideoPlaying && !hasStartedMainVideoPlayback &&
    !needsManualFullVideoPlay;
  const [isVideoFullscreen, setIsVideoFullscreen] = useState(false);
  const [posterFailure, setPosterFailure] = useState<{
    source: string
    stage: 'recent' | 'direct' | 'final'
  }>();
  const [isPiPLocked, setIsPiPLocked] = useState(false);
  const [pipLockedSrc, setPipLockedSrc] = useState<string | undefined>(undefined);
  const [captionsOn, setCaptionsOn] = useState(false);
  const readCaptionPreference = useCallback(() => {
    try {
      const saved = window.localStorage.getItem('videoCaptionsOn');
      if (saved !== null) { setCaptionsOn(saved === '1'); }
    } catch { /* Storage may be unavailable. */ }
  }, []);
  const [activeCaptionIndex, setActiveCaptionIndex] = useState(0);
  const [shouldUseCompatibilityPlayback, setShouldUseCompatibilityPlayback] =
    useState(false);
  const [subtitleTracks, setSubtitleTracks] = useState<SubtitleTrack[] | null>(null);
  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);
  const langBtnRef = useRef<HTMLButtonElement>(null);
  const [langMenuRect, setLangMenuRect] = useState<{ top: number, left: number, width: number } | null>(null);
  const [langMenuIgnoreUntil, setLangMenuIgnoreUntil] = useState(0);
  const storageLangIndexKey = useMemo(() => `videoCaptionIndex:${photo.id}`,[photo.id]);
  const storageLangSrcKey = useMemo(() => `videoCaptionSrc:${photo.id}`,[photo.id]);
  const isProgrammaticCaptionChange = useRef(false);
  const updateLangMenuRect = () => {
    try {
      const r = langBtnRef.current?.getBoundingClientRect();
      if (r) { setLangMenuRect({ top: r.bottom - 2, left: r.right, width: r.width }); }
    } catch {}
  };

  useEffect(() => {
    if (!isLangMenuOpen) { return; }
    updateLangMenuRect();
    const onAny = () => updateLangMenuRect();
    const onClickOutside = (e: MouseEvent) => {
      const btn = langBtnRef.current;
      const target = e.target as HTMLElement | null;
      const isInsideMenu = !!target?.closest?.('[data-subtitle-lang-menu]');
      if (btn && (btn.contains(target as Node) || isInsideMenu)) { return; }
      setIsLangMenuOpen(false);
    };
    window.addEventListener('scroll', onAny, true);
    window.addEventListener('resize', onAny);
    window.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('scroll', onAny, true);
      window.removeEventListener('resize', onAny);
      window.removeEventListener('mousedown', onClickOutside);
    };
  }, [isLangMenuOpen]);
  const [lastInlineWasPlaying, setLastInlineWasPlaying] = useState(false);
  const [zoomSource, setZoomSource] = useState<{ url: string; useCompatibility: boolean }>();
  const [zoomStartTime, setZoomStartTime] = useState<number | undefined>(undefined);
  const playbackMediaId = useRef(photo.id);
  useEffect(() => {
    if (playbackMediaId.current === photo.id) { return; }
    playbackMediaId.current = photo.id;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsVideoZoomOpen(false);
    setIsFullVideoPlaying(false);
    setIsPreparingFullVideo(false);
    setFullVideoDeliveryUrl(undefined);
    setFullVideoDeliveryExpiresAt(undefined);
    setIsMainVideoActuallyPlaying(false);
    setIsFullVideoFrameReady(false);
    setHasFullVideoPlaybackError(false);
    setStartupPreviewSuppressed(false);
    setNeedsManualFullVideoPlay(false);
    setNeedsManualPiP(false);
    setIsFullVideoBuffering(false);
    setIsWaitingForMainVideo(false);
    retriedPlaybackUrls.current.clear();
    fullVideoResumeTime.current = 0;
    fullVideoAttemptRef.current += 1;
    pipRequested.current = false;
    setHasDecodedPreviewFrame(false);
    setHasStartedMainVideoPlayback(false);
    setReadyPreviewSrc(undefined);
    setShouldUseCompatibilityPlayback(false);
  }, [photo.id]);

  const swipeWarmup = useMemo(() => ({
    photoId: photo.id, next: swipeNextPath, previous: swipePreviousPath, deferredSwipePaths,
  }), [photo.id, swipeNextPath, swipePreviousPath, deferredSwipePaths]);
  const resolvedSwipePaths = useRef<{
    source: typeof swipeWarmup
    next?: string
    previous?: string
  }>(undefined);
  const completedSwipeWarmup = useRef<typeof swipeWarmup | undefined>(undefined);
  // Give current media and related posters the first chance to load before
  // warming swipe destinations. Rapid navigation can discard this work.
  useEffect(() => {
    if (!swipeWarmup.deferredSwipePaths && !swipeWarmup.previous && !swipeWarmup.next) { return; }
    let active = true;
    let dwellTimer: number | undefined;
    let pendingIdle: number | undefined;
    const cancel = () => {
      if (dwellTimer !== undefined) { window.clearTimeout(dwellTimer); }
      if (pendingIdle !== undefined) { window.cancelIdleCallback?.(pendingIdle); }
      dwellTimer = pendingIdle = undefined;
    };
    const isAvailable = () => !isStartingFullVideo && !document.hidden && navigator.onLine;
    const prefetch = () => {
      pendingIdle = undefined;
      if (completedSwipeWarmup.current === swipeWarmup || !isAvailable()) { return; }
      const { previous, next } = resolvedSwipePaths.current?.source === swipeWarmup
        ? resolvedSwipePaths.current : swipeWarmup;
      const path = getLastDetailNavigationDirection() === 'previous'
        ? previous ?? next : next ?? previous;
      if (!path) { return; }
      completedSwipeWarmup.current = swipeWarmup;
      router.prefetch(path);
    };
    const schedule = () => {
      if (!isAvailable()) { cancel(); return; }
      const { previous, next } = resolvedSwipePaths.current?.source === swipeWarmup
        ? resolvedSwipePaths.current : swipeWarmup;
      if (!previous && !next) { return; }
      if (completedSwipeWarmup.current === swipeWarmup ||
          pendingIdle !== undefined || dwellTimer !== undefined) { return; }
      dwellTimer = window.setTimeout(() => {
        dwellTimer = undefined;
        if (typeof window.requestIdleCallback === 'function' && typeof window.cancelIdleCallback === 'function') {
          pendingIdle = window.requestIdleCallback(prefetch, { timeout: 300 });
        } else {
          prefetch();
        }
      }, 250);
    };
    const onNavigationStart = () => {
      completedSwipeWarmup.current = swipeWarmup;
      cancel();
    };
    // The player does not render these paths. Publish them to the swipe
    // handlers without rerendering the player when related cards stream in.
    void swipeWarmup.deferredSwipePaths?.then(paths => {
      if (!active) { return; }
      resolvedSwipePaths.current = {
        source: swipeWarmup, next: paths.swipeNextPath, previous: paths.swipePreviousPath,
      };
      schedule();
    }, () => undefined);
    schedule();
    document.addEventListener('visibilitychange', schedule);
    window.addEventListener('pageshow', schedule);
    window.addEventListener('online', schedule);
    window.addEventListener('offline', schedule);
    window.addEventListener(DETAIL_NAVIGATION_START_EVENT, onNavigationStart);
    return () => {
      active = false;
      cancel();
      document.removeEventListener('visibilitychange', schedule);
      window.removeEventListener('pageshow', schedule);
      window.removeEventListener('online', schedule);
      window.removeEventListener('offline', schedule);
      window.removeEventListener(DETAIL_NAVIGATION_START_EVENT, onNavigationStart);
    };
  }, [isStartingFullVideo, router, swipeWarmup]);

  useEffect(() => {
    if (!shouldSuspendVideoPreviews({
      isMainVideoActuallyPlaying,
      isVideoFullscreen,
    })) { return; }
    setFullVideoPlaybackActive(true);
    return () => setFullVideoPlaybackActive(false);
  }, [isMainVideoActuallyPlaying, isVideoFullscreen]);

  const shouldSuspendRelatedPreviews = isVideoZoomOpen ||
    (isFullVideoPlaying && isWaitingForMainVideo && !needsManualFullVideoPlay);
  useEffect(() => {
    if (!broadcastDetailVideoPlayback || !isVideo || !shouldSuspendRelatedPreviews) { return; }
    // Prioritize a starting or buffering main video. Once it is playing
    // or paused, the related grid can use its normal viewport preview budget.
    return suspendDetailPreviews(photo.id);
  }, [
    broadcastDetailVideoPlayback,
    isVideo,
    photo.id,
    shouldSuspendRelatedPreviews,
  ]);

  // Inline full-video playback should not pause previews elsewhere on the
  // page. Only an actual browser/video fullscreen session owns playback.
  useEffect(() => {
    if (!isVideo || !isFullVideoPlaying) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsVideoFullscreen(false);
      return;
    }
    const video = videoRef.current;
    const updateFullscreen = () => {
      const documentFullscreen = document.fullscreenElement === video;
      const webkitFullscreen = (video as any)?.webkitPresentationMode ===
        'fullscreen';
      setIsVideoFullscreen(documentFullscreen || webkitFullscreen);
    };
    document.addEventListener('fullscreenchange', updateFullscreen);
    video?.addEventListener('webkitbeginfullscreen', updateFullscreen);
    video?.addEventListener('webkitendfullscreen', updateFullscreen);
    updateFullscreen();
    return () => {
      document.removeEventListener('fullscreenchange', updateFullscreen);
      video?.removeEventListener('webkitbeginfullscreen', updateFullscreen);
      video?.removeEventListener('webkitendfullscreen', updateFullscreen);
    };
  }, [isFullVideoPlaying, isVideo]);

  const appText = useAppText();

  const mediaAspectRatio = getMediaAspectRatio(photo);
  const posterSrc = getMediaPosterUrl(photo);
  const previewSrc = getMediaPreviewUrl(photo);
  const compatibilityMp4Url = useMemo(
    () => getCompatibilityPlaybackUrl(previewSrc ?? photo.url),
    [photo.url, previewSrc],
  );
  const compatibilityPlaybackUrl = resolveOptimizedPlaybackUrl
    ? compatibilityMp4Url
    : undefined;
  const priorityPreviewAllowed = usePriorityVideoPreviewAllowed(
    isVideo && videoPreviewMode !== 'off' && Boolean(broadcastDetailVideoPlayback || priority),
  );
  const previewsEnabled = videoPreviewMode !== 'off' &&
    (!(broadcastDetailVideoPlayback || priority) || priorityPreviewAllowed);
  const previewSource = usePreviewSourceRecovery(
    previewSrc,
    isVideo && !isVideoZoomOpen && (
      isStartingFullVideo || (previewsEnabled && !isFullVideoPlaying)
    ),
    ref,
  );
  const automaticPreviewSrc = previewSource.failed ? undefined : previewSource.src;
  const posterFailureStage = posterFailure?.source === posterSrc
    ? posterFailure?.stage
    : undefined;
  const hasPosterFailed = posterFailureStage === 'final';
  const preferDirectPoster = Boolean(priority && isGeneratedDrivePoster(posterSrc));
  const recentPoster = useMemo(() => preferDirectPoster && posterSrc
    ? getRecentGridPoster(posterSrc) : undefined, [posterSrc, preferDirectPoster]);
  const useDirectPoster = preferDirectPoster && (!posterFailureStage || posterFailureStage === 'recent');
  const activePosterSrc = useDirectPoster && !posterFailureStage ? recentPoster ?? posterSrc : posterSrc;
  if (useDirectPoster && drivePosterOrigin) { preconnect(drivePosterOrigin); }
  const displayTranscodeStatus = getDisplayTranscodeStatus(photo);
  const currentVideoUrl = isFullVideoPlaying
    ? (
      shouldUseCompatibilityPlayback && compatibilityPlaybackUrl
        ? compatibilityPlaybackUrl
        : photo.url
    )
    : (automaticPreviewSrc || '');
  // Full playback is deliberately progressive from the single original file.
  // The browser uses byte ranges to keep buffering ahead while it plays.
  const fullVideoManifestUrl = undefined;
  const fullVideoSourceUrl = isFullVideoPlaying
    ? fullVideoDeliveryUrl ?? getFullVideoBridgeUrl(currentVideoUrl)
    : currentVideoUrl;
  const fullVideoCompatibilityUrl = compatibilityPlaybackUrl
    ? getFullVideoBridgeUrl(compatibilityPlaybackUrl)
    : undefined;

  const handleFullVideoPlayFailure = useCallback((
    video: HTMLVideoElement,
    attempt: number,
    blocked: boolean,
  ) => {
    // A retry can replace the request without replacing the video or its URL.
    if (
      video === fullVideoRef.current &&
      attempt === fullVideoAttemptRef.current &&
      video.paused &&
      (blocked || video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA)
    ) {
      setNeedsManualFullVideoPlay(true);
    }
  }, []);

  const recoverFullVideoPlayback = useCallback((
    video: HTMLVideoElement,
    errorCode = video.error?.code,
  ) => {
    // load() and route changes can abort an obsolete media request.
    if (video !== fullVideoRef.current || !errorCode || errorCode === 1 ||
      (errorCode === 2 && !navigator.onLine) || video.dataset.fullVideoHlsInitializing === 'true') { return; }
    const usedUrls = retriedPlaybackUrls.current;
    const currentUrl = video.getAttribute('src');
    const original = getFullVideoBridgeUrl(photo.url);
    const compatibility = compatibilityPlaybackUrl &&
      (unavailableFullVideoWarmups.current.get(compatibilityPlaybackUrl) ?? 0) <= Date.now()
      ? fullVideoCompatibilityUrl
      : undefined;
    const previewWasRunning = !hasStartedMainVideoPlayback && !startupPreviewSuppressed &&
      Boolean(previewVideoRef.current);
    // Do one decoder-only retry when the original failed while its preview
    // was using another decoder. The usual format fallback still follows.
    const retryWithoutPreview = previewWasRunning && errorCode === 3;
    const retryUrl = retryWithoutPreview
      ? (shouldUseCompatibilityPlayback && fullVideoCompatibilityUrl) || original
      : selectRetryVideoPlaybackUrl({
        sourceUrl: original,
        compatibilityUrl: compatibility,
        wasUsingCompatibility: shouldUseCompatibilityPlayback,
        errorCode,
        retriedUrls: usedUrls,
      });
    const attempt = ++fullVideoAttemptRef.current;
    if (!retryUrl) {
      pipRequested.current = false;
      setIsFullVideoPlaying(false);
      setIsPreparingFullVideo(false);
      setIsMainVideoActuallyPlaying(false);
      setIsWaitingForMainVideo(false);
      setHasFullVideoPlaybackError(true);
      return;
    }
    if (!retryWithoutPreview) { usedUrls.add(retryUrl); }
    const usingCompatibility = retryUrl === fullVideoCompatibilityUrl;
    const alternateSource = usingCompatibility ? compatibilityPlaybackUrl : photo.url;
    // Reuse an already authorized alternate encoding when the decoder rejects
    // the current file. A network error or retry of the same file still re-signs.
    const preparedAlternate = errorCode !== 2 &&
      usingCompatibility !== shouldUseCompatibilityPlayback && alternateSource
      ? preparedFullVideoDownloads.current.get(alternateSource)
      : undefined;
    const usePrepared = preparedAlternate && preparedAlternate.expiresAt > Date.now() + 10_000;
    const deliveryUrl = usePrepared
      ? preparedAlternate.url
      : getFreshFullVideoBridgeUrl(retryUrl, attempt);
    const resumeTime = video.currentTime;
    if (Number.isFinite(resumeTime) && resumeTime > 0) {
      fullVideoResumeTime.current = resumeTime;
    }
    flushSync(() => {
      if (previewWasRunning) { setStartupPreviewSuppressed(true); }
      setFullVideoRetryCount(count => count + 1);
      setNeedsManualFullVideoPlay(false);
      setIsFullVideoFrameReady(false);
      setIsMainVideoActuallyPlaying(false);
      setIsWaitingForMainVideo(true);
      setHasStartedMainVideoPlayback(false);
      setShouldUseCompatibilityPlayback(usingCompatibility);
      setFullVideoDeliveryUrl(deliveryUrl);
      setFullVideoDeliveryExpiresAt(usePrepared
        ? preparedAlternate.expiresAt : Date.now() + FULL_VIDEO_URL_TTL_MS);
    });
    const restart = () => {
      if (fullVideoRef.current !== video || fullVideoAttemptRef.current !== attempt) { return; }
      // React has already requested a changed src. Only restart unchanged URLs.
      if (deliveryUrl === currentUrl) { video.load(); }
      void video.play().catch((error: unknown) => {
        handleFullVideoPlayFailure(
          video,
          attempt,
          error instanceof Error && error.name === 'NotAllowedError',
        );
      });
    };
    // Let the detached preview release its decoder before retrying playback.
    if (previewWasRunning) { queueMicrotask(restart); }
    else { restart(); }
  }, [
    compatibilityPlaybackUrl, fullVideoCompatibilityUrl, handleFullVideoPlayFailure,
    hasStartedMainVideoPlayback, photo.url, shouldUseCompatibilityPlayback, startupPreviewSuppressed,
  ]);

  const showManualFullVideoPlay = useCallback(() => {
    setNeedsManualFullVideoPlay(true);
  }, []);
  useFullVideoPlaybackWatchdog({
    active: isFullVideoPlaying && !needsManualFullVideoPlay && !isVideoZoomOpen,
    attempt: fullVideoRetryCount,
    videoRef: fullVideoRef,
    onTimeout: recoverFullVideoPlayback,
    onBufferingChange: setIsFullVideoBuffering,
    onDecodedPause: hasStartedMainVideoPlayback ? undefined : showManualFullVideoPlay,
  });

  const renewFullVideoPlayback = useCallback(async (controller: AbortController) => {
    const bridgeUrl = getFullVideoBridgeUrl(currentVideoUrl);
    if (!bridgeUrl.startsWith('/api/media/full-video')) {
      return false;
    }
    const video = fullVideoRef.current;
    if (!video) { return false; }
    const sourceBeforeRenewal = video.getAttribute('src');
    try {
      const response = await fetchFullVideoDownloadHeaders(bridgeUrl, controller);
      if (controller.signal.aborted) { return false; }
      const signedUrl = response.headers.get('x-media-signed-download');
      const expiresAt = Number(response.headers.get(
        'x-media-signed-download-expires-at',
      ));
      if (!response.ok || !signedUrl || !Number.isFinite(expiresAt) ||
        expiresAt <= Date.now()) {
        return false;
      }
      if (fullVideoRef.current !== video ||
        video.getAttribute('src') !== sourceBeforeRenewal) { return false; }
      if (sourceBeforeRenewal === signedUrl) {
        setFullVideoDeliveryExpiresAt(expiresAt);
        return true;
      }
      pendingRenewalResume.current = {
        attempt: ++fullVideoAttemptRef.current,
        source: signedUrl,
        time: Number.isFinite(video.currentTime) ? video.currentTime : 0,
        wasPlaying: !video.paused && !video.ended,
      };
      setFullVideoDeliveryExpiresAt(expiresAt);
      setFullVideoDeliveryUrl(signedUrl);
      return true;
    } catch {
      return false;
    }
  }, [currentVideoUrl]);

  useEffect(() => {
    if (!isVideo || !isFullVideoPlaying) { return; }
    const expiresAt = fullVideoDeliveryExpiresAt ??
      Date.now() + FULL_VIDEO_URL_TTL_MS;
    const getDelay = () => expiresAt - Date.now() - FULL_VIDEO_RENEWAL_LEAD_MS;
    let timer: number | undefined;
    let controller: AbortController | undefined;
    const cancelRenewal = () => {
      controller?.abort();
      controller = undefined;
      window.clearTimeout(timer);
    };
    const scheduleRenewal = (delay: number, allowRetry = true) => {
      timer = window.setTimeout(async () => {
        const request = new AbortController();
        controller = request;
        const renewed = await renewFullVideoPlayback(request);
        if (controller !== request) { return; }
        controller = undefined;
        if (!renewed && allowRetry && Date.now() + 30_000 < expiresAt) {
          scheduleRenewal(30_000, false);
        }
      }, delay);
    };
    const onNavigationStart = () => {
      cancelRenewal();
      // If navigation stalls, the original player still needs a valid URL.
      scheduleRenewal(Math.max(DETAIL_NAVIGATION_GRACE_MS, getDelay()));
    };
    scheduleRenewal(Math.max(1_000, getDelay()));
    if (broadcastDetailVideoPlayback) {
      window.addEventListener(DETAIL_NAVIGATION_START_EVENT, onNavigationStart);
    }
    return () => {
      cancelRenewal();
      window.removeEventListener(DETAIL_NAVIGATION_START_EVENT, onNavigationStart);
    };
  }, [broadcastDetailVideoPlayback, fullVideoDeliveryExpiresAt, isFullVideoPlaying, isVideo, renewFullVideoPlayback]);

  useEffect(() => {
    const pending = pendingFullVideoWarmups.current;
    const prepared = preparedFullVideoDownloads.current;
    const cancelWarmups = () => {
      window.clearTimeout(alternateWarmupTimer.current);
      alternateWarmupTimer.current = undefined;
      pending.forEach(controller => controller.abort());
      pending.clear();
    };
    deferDetailWarmupsUntil.current = 0;
    const onNavigationStart = () => {
      deferDetailWarmupsUntil.current = Date.now() + DETAIL_NAVIGATION_GRACE_MS;
      cancelWarmups();
    };
    if (broadcastDetailVideoPlayback) {
      window.addEventListener(DETAIL_NAVIGATION_START_EVENT, onNavigationStart);
    }
    return () => {
      window.removeEventListener(DETAIL_NAVIGATION_START_EVENT, onNavigationStart);
      cancelWarmups();
      prepared.clear();
    };
  }, [broadcastDetailVideoPlayback, photo.id, photo.url, compatibilityPlaybackUrl]);

  const warmFullVideoDownload = useCallback((
    sourceUrl = photo.url,
    verifyExists = false,
    requestPriority: RequestPriority = 'auto',
  ) => {
    if (!isVideo || !sourceUrl) { return; }
    const bridgeUrl = getFullVideoBridgeUrl(sourceUrl);
    const url = verifyExists ? `${bridgeUrl}&verify=1` : bridgeUrl;
    if (!url.startsWith('/api/media/full-video')) { return; }
    if (pendingFullVideoWarmups.current.has(sourceUrl)) { return; }
    if (verifyExists &&
      (unavailableFullVideoWarmups.current.get(sourceUrl) ?? 0) > Date.now()) {
      return;
    }
    const prepared = preparedFullVideoDownloads.current.get(sourceUrl);
    if (prepared && prepared.expiresAt > Date.now() + 10_000) { return; }
    const controller = new AbortController();
    pendingFullVideoWarmups.current.set(sourceUrl, controller);
    void fetchFullVideoDownloadHeaders(url, controller, requestPriority).then(response => {
      if (controller.signal.aborted) { return; }
      if (verifyExists && response.status === 404) {
        unavailableFullVideoWarmups.current.set(
          sourceUrl,
          Date.now() + 5 * 60_000,
        );
        return;
      }
      const signedUrl = response.headers.get('x-media-signed-download');
      const expiresAt = Number(response.headers.get(
        'x-media-signed-download-expires-at',
      ));
      if (!response.ok || !signedUrl || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        return;
      }
      if (priority) {
        // Establish the storage connection before the user starts the video.
        const storage = new URL(signedUrl);
        if (storage.protocol === 'https:') { preconnect(storage.origin); }
      }
      preparedFullVideoDownloads.current.set(sourceUrl, { url: signedUrl, expiresAt });
    }).catch(() => undefined).finally(() => {
      if (pendingFullVideoWarmups.current.get(sourceUrl) === controller) {
        pendingFullVideoWarmups.current.delete(sourceUrl);
      }
    });
  }, [isVideo, photo.url, priority]);
  const getPreferredFullVideoUrl = useCallback(() => {
    const preparedCompatibility = compatibilityPlaybackUrl &&
      preparedFullVideoDownloads.current.get(compatibilityPlaybackUrl);
    if (compatibilityPlaybackUrl &&
      (unavailableFullVideoWarmups.current.get(compatibilityPlaybackUrl) ?? 0) > Date.now()) {
      return photo.url;
    }
    if (preparedCompatibility &&
      preparedCompatibility.expiresAt > Date.now() + 10_000) {
      return compatibilityPlaybackUrl;
    }
    if (!compatibilityPlaybackUrl || !isMatroskaPlaybackUrl(photo.url)) { return photo.url; }
    const capabilityVideo = videoRef.current ?? document.createElement('video');
    return selectInitialVideoPlaybackUrl({
      sourceUrl: photo.url,
      compatibilityUrl: compatibilityPlaybackUrl,
      nativeMatroskaSupport: capabilityVideo.canPlayType('video/x-matroska'),
    });
  }, [compatibilityPlaybackUrl, photo.url]);
  const getPlaybackSource = () => {
    const selected = getPreferredFullVideoUrl();
    const prepared = preparedFullVideoDownloads.current.get(selected);
    const usePrepared = prepared && prepared.expiresAt > Date.now() + 10_000;
    return {
      url: usePrepared ? prepared.url : getFullVideoBridgeUrl(selected),
      expiresAt: usePrepared ? prepared.expiresAt : Date.now() + FULL_VIDEO_URL_TTL_MS,
      useCompatibility: selected === compatibilityPlaybackUrl,
    };
  };
  const startFullVideo = () => {
    const selected = hasFullVideoPlaybackError
      ? getPreferredFullVideoUrl()
      : undefined;
    const source = selected
      ? {
        url: getFreshFullVideoBridgeUrl(
          getFullVideoBridgeUrl(selected),
          fullVideoAttemptRef.current + 1,
        ),
        expiresAt: Date.now() + FULL_VIDEO_URL_TTL_MS,
        useCompatibility: selected === compatibilityPlaybackUrl,
      }
      : getPlaybackSource();
    if (broadcastDetailVideoPlayback) {
      // A play action belongs to the still-mounted player even after a stalled route change.
      deferDetailWarmupsUntil.current = 0;
      window.clearTimeout(alternateWarmupTimer.current);
      alternateWarmupTimer.current = undefined;
      const alternate = source.useCompatibility ? photo.url : compatibilityPlaybackUrl;
      if (alternate) {
        pendingFullVideoWarmups.current.get(alternate)?.abort();
        pendingFullVideoWarmups.current.delete(alternate);
      }
    }
    retriedPlaybackUrls.current.clear();
    fullVideoResumeTime.current = 0;
    fullVideoAttemptRef.current += 1;
    pipRequested.current = false;
    flushSync(() => {
      readCaptionPreference();
      setHasFullVideoPlaybackError(false);
      setNeedsManualFullVideoPlay(false);
      setNeedsManualPiP(false);
      setHasStartedMainVideoPlayback(false);
      setStartupPreviewSuppressed(false);
      setIsFullVideoFrameReady(false);
      setShouldUseCompatibilityPlayback(source.useCompatibility);
      setFullVideoDeliveryUrl(source.url);
      setFullVideoDeliveryExpiresAt(source.expiresAt);
      setIsFullVideoPlaying(true);
      setIsWaitingForMainVideo(true);
      setIsPiPLocked(false);
    });
    return { video: fullVideoRef.current, useCompatibility: source.useCompatibility };
  };
  const toggleFullVideoPiP = async (video: HTMLVideoElement) => {
    const succeeded = await VideoPlaybackManager.togglePiP(video);
    if (fullVideoRef.current === video) { setNeedsManualPiP(!succeeded); }
  };
  const warmPreferredFullVideoDownload = useCallback(() => {
    if (broadcastDetailVideoPlayback) {
      const preferred = getPreferredFullVideoUrl();
      warmFullVideoDownload(preferred, preferred === compatibilityPlaybackUrl);
      return;
    }
    warmFullVideoDownload(photo.url);
    if (compatibilityPlaybackUrl) {
      warmFullVideoDownload(compatibilityPlaybackUrl, true);
    }
  }, [
    broadcastDetailVideoPlayback,
    compatibilityPlaybackUrl,
    getPreferredFullVideoUrl,
    photo.url,
    warmFullVideoDownload,
  ]);
  const prewarmFullVideoDownload = useCallback(() => {
    if (Date.now() < deferDetailWarmupsUntil.current ||
      (broadcastDetailVideoPlayback && fullVideoRef.current)) { return; }
    const preferred = priority ? getPreferredFullVideoUrl() : undefined;
    if (broadcastDetailVideoPlayback && preferred && compatibilityPlaybackUrl) {
      const prefersCompatibility = preferred === compatibilityPlaybackUrl;
      warmFullVideoDownload(preferred, prefersCompatibility);
      // Give the chosen file a head start before preparing its alternate.
      alternateWarmupTimer.current ??= window.setTimeout(() => {
        alternateWarmupTimer.current = undefined;
        if (Date.now() >= deferDetailWarmupsUntil.current) {
          warmFullVideoDownload(
            prefersCompatibility ? photo.url : compatibilityPlaybackUrl,
            !prefersCompatibility,
            'low',
          );
        }
      }, 400);
      return;
    }
    warmFullVideoDownload(photo.url, false, preferred === photo.url ? 'auto' : 'low');
    if (!priority || !compatibilityPlaybackUrl) { return; }
    warmFullVideoDownload(
      compatibilityPlaybackUrl, true, preferred === compatibilityPlaybackUrl ? 'auto' : 'low',
    );
  }, [
    broadcastDetailVideoPlayback, compatibilityPlaybackUrl, getPreferredFullVideoUrl,
    photo.url, priority, warmFullVideoDownload,
  ]);
  useAdaptiveFullVideoPlayback({
    // Zoom owns the active full-video session while open; keeping the inline
    // controller detached prevents two HLS pipelines from downloading at once.
    active: isVideo && isFullVideoPlaying && !isVideoZoomOpen,
    videoRef,
    sourceUrl: fullVideoSourceUrl,
    compatibilityUrl: fullVideoCompatibilityUrl,
    manifestUrl: fullVideoManifestUrl,
    onTelemetry: (telemetry: FullVideoTelemetry) => {
      // Keep diagnostics observable without coupling playback to UI state.
      try {
        window.dispatchEvent(new CustomEvent('media-full-video-telemetry', {
          detail: { mediaId: photo.id, ...telemetry },
        }));
      } catch { /* browser may be tearing down the page */ }
    },
    onProgressiveFallback: (url) => {
      if (fullVideoCompatibilityUrl && url === fullVideoCompatibilityUrl) {
        setShouldUseCompatibilityPlayback(true);
      }
    },
  });
  const {
    shouldMount: shouldMountPreview,
    shouldPlay: shouldPlayPreview,
    isActive: isPreviewActive,
    isExiting: isPreviewExiting,
    markPrepared: markPreviewPrepared,
  } = useVideoPreviewLifecycle({
    ref,
    enabled: Boolean(
      isVideo &&
      previewsEnabled &&
      automaticPreviewSrc &&
      !isFullVideoPlaying,
    ),
    preloadEnabled: Boolean(
      isVideo &&
      previewsEnabled && !broadcastDetailVideoPlayback &&
      automaticPreviewSrc &&
      !isFullVideoPlaying &&
      !mountPreviewOnlyWhenVisible,
    ),
    mountOnlyWhenVisible:
      Boolean(broadcastDetailVideoPlayback || mountPreviewOnlyWhenVisible),
    startupPriority: Boolean(priority || broadcastDetailVideoPlayback),
    preloadUrl: automaticPreviewSrc,
  });
  const shouldRenderPreview = shouldMountPreview || isPreviewExiting;
  const isAutomaticPreviewActive = !isVideoZoomOpen && isPreviewActive;
  // Keep an existing moving preview while the main video fetches its first frame.
  // A cold or failed preview must not start another download on the Play click.
  const shouldPlayStartupPreview = Boolean(automaticPreviewSrc && isStartingFullVideo &&
    hasDecodedPreviewFrame && readyPreviewSrc === automaticPreviewSrc &&
    !isFullVideoFrameReady && !isVideoZoomOpen && !startupPreviewSuppressed);
  const shouldPlayAutomaticPreview = !isVideoZoomOpen && (shouldPlayPreview || shouldPlayStartupPreview);
  const shouldKeepPreviewVideo = Boolean(
    automaticPreviewSrc &&
    (shouldPlayStartupPreview || (previewsEnabled && !isFullVideoPlaying && shouldRenderPreview)),
  );
  const isAutomaticPreviewReady =
    Boolean(automaticPreviewSrc && readyPreviewSrc === automaticPreviewSrc) &&
    (broadcastDetailVideoPlayback || isAutomaticPreviewActive);
  const showDetailPoster = broadcastDetailVideoPlayback &&
    (!shouldKeepPreviewVideo || !isAutomaticPreviewReady);

  // Mobile browsers can suspend the compositor and media decoder while the
  // device is locked. Re-assert the visible image/video state on resume so a
  // stale black video layer never hides the poster while the decoder wakes.
  useEffect(() => () => window.clearTimeout(resumeImageTimer.current), []);
  useEffect(() => {
    // Preview playback has its own recovery hook. Only the main player
    // should run this repair and temporarily prioritize its poster.
    if (!isVideo || !isMainVideoActuallyPlaying) { return; }
    let resumeFrame: number | undefined;
    const recoverMedia = () => {
      if (document.hidden || resumeFrame !== undefined) { return; }
      // Browsers can deliver pageshow, resume, visibilitychange and focus
      // together on wake. Repair the video once for that frame.
      resumeFrame = window.requestAnimationFrame(() => {
        resumeFrame = undefined;
        if (document.hidden) { return; }
        setIsPageResuming(true);
        const video = fullVideoRef.current;
        if (video) {
          try {
            if (video.error || video.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) {
              video.load();
            }
            void video.play().catch(() => undefined);
          } catch { /* browser may still be restoring the document */ }
        }
        window.clearTimeout(resumeImageTimer.current);
        resumeImageTimer.current = window.setTimeout(() => setIsPageResuming(false), 900);
      });
    };
    const onVisibilityChange = () => {
      if (!document.hidden) { recoverMedia(); }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('resume', recoverMedia);
    window.addEventListener('pageshow', recoverMedia);
    window.addEventListener('focus', recoverMedia);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('resume', recoverMedia);
      window.removeEventListener('pageshow', recoverMedia);
      window.removeEventListener('focus', recoverMedia);
      if (resumeFrame !== undefined) { window.cancelAnimationFrame(resumeFrame); }
    };
  }, [isMainVideoActuallyPlaying, isVideo]);

  const previewRecovery = useVideoPreviewRecovery({
    videoRef: previewVideoRef,
    active: isVideo && shouldPlayAutomaticPreview,
    suspendRecovery: isFullVideoPlaying,
    recoverWhileInactive: shouldMountPreview && !broadcastDetailVideoPlayback &&
      !isFullVideoPlaying,
    src: automaticPreviewSrc,
    onFatalError: previewSource.onFatalError,
  });
  const markPreviewFrameReady = () => {
    if (!automaticPreviewSrc) { return false; }
    setHasDecodedPreviewFrame(true);
    setReadyPreviewSrc(automaticPreviewSrc);
    return !isFullVideoPlaying && !isVideoZoomOpen && markPreviewPrepared();
  };
  // Full-mode tiles are large, so prepare several upcoming images before the
  // user reaches them. Video previews use a separate strict viewport hook.
  const fullImagePreloadDistance = typeof window === 'undefined'
    ? 0
    : window.innerHeight * FULL_IMAGE_LOAD_AHEAD_VIEWPORTS;
  const {
    isInRange: isInPreloadRange,
    isVisible: isFullCardVisible,
  } = useMediaPreload({
    ref,
    preloadAheadPx: fullImagePreloadDistance,
    deferInitialMeasurement: true,
    retainAfterLeavingRange: false,
    trackViewport: !priority,
  });
  // Keep the poster/image element mounted for every public full-page item.
  // Native lazy loading and the shared range observer prepare upcoming
  // images without measuring every previously loaded card on mount.
  const shouldLoadPreviewImage = true;
  const eagerMediaImage = Boolean(priority) || initiallyLoadPreviewImage ||
    isPageResuming || isInPreloadRange || isFullCardVisible;
  // Keep upcoming images warm without making them compete at the same
  // priority as the card a fast scroll just brought onto the screen.
  // Eager, high-priority images also get preload hints on the initial HTML.
  // On client navigation, the image itself carries the request priority.
  const imageFetchPriority = priority || isFullCardVisible
    ? 'high' : !initiallyLoadPreviewImage && isInPreloadRange ? 'low' : 'auto';
  // Do not prewarm every original video when a long full page mounts. That
  // creates one signed-download request per card (including cards hundreds of
  // rows below the viewport), exhausting browser/network memory and causing
  // the page to crash while scrolling. Cards near the viewport are warmed;
  // pointer-hover and explicit play still warm immediately on demand.
  useEffect(() => {
    if (!preloadFullVideoDownload || !isVideo || (!priority && !isInPreloadRange)) { return; }
    prewarmFullVideoDownload();
  }, [
    isInPreloadRange,
    isVideo,
    preloadFullVideoDownload,
    priority,
    prewarmFullVideoDownload,
  ]);
  const shouldLoadVideoPoster = shouldLoadPreviewImage &&
    Boolean(posterSrc && !hasPosterFailed);
  const showZoomControls = _showZoomControls && areZoomControlsShown && !isVideo;

  useEffect(() => {
    // Passive Full-feed cards never need to read storage during hydration.
    // Explicit subtitle preloading can expose its controls before playback.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (isVideo && preloadSubtitleManifest) { readCaptionPreference(); }
  }, [isVideo, preloadSubtitleManifest, readCaptionPreference]);

  const fetchSubtitleManifest = useCallback(async (signal: AbortSignal, priority: RequestPriority = 'auto') => {
    // Add a cache-busting param to avoid stale JSON from proxies
    const manifestUrl =
      `${getSubtitleProxyManifestUrl(photo.id)}?t=${Date.now()}`;
    try {
      const res = await fetch(manifestUrl, { cache: 'no-store', signal, priority });
      if (signal.aborted) { return; }
      if (!res.ok) { setSubtitleTracks(null); return; }
      const tracks = parseSubtitleManifest(await res.json().catch(() => null));
      if (signal.aborted) { return; }
      setSubtitleTracks(tracks.length > 0 ? tracks : null);
      // Adjust active index if needed
      setActiveCaptionIndex((idx) => {
        const max = (tracks.length || 1) - 1;
        return Math.min(idx, Math.max(0, max));
      });
    } catch {
      if (!signal.aborted) { setSubtitleTracks(null); }
    }
  }, [photo.id]);

  // Discover tracks when the full player opens, or earlier when explicitly
  // requested by the caller. Inline/zoom handoffs share the same tracks.
  const shouldLoadSubtitles = isVideo && (isFullVideoPlaying || isVideoZoomOpen || preloadSubtitleManifest);
  useEffect(() => {
    if (!shouldLoadSubtitles) { return; }
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchSubtitleManifest(controller.signal, preloadSubtitleManifest ? 'auto' : 'low');
    return () => controller.abort();
  }, [
    fetchSubtitleManifest,
    photo.url,
    preloadSubtitleManifest,
    shouldLoadSubtitles,
  ]);

  // Refresh manifest each time the language menu opens
  useEffect(() => {
    if (!isVideo || !isLangMenuOpen) { return; }
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchSubtitleManifest(controller.signal);
    return () => controller.abort();
  }, [fetchSubtitleManifest, isLangMenuOpen, isVideo, photo.url]);
  // Detect in-band text tracks and keep them hidden by default
  useEffect(() => {
    const v = fullVideoRef.current;
    if (!v) { return; }
    const refresh = () => {
      try {
        const tracks: TextTrackList = v.textTracks as any;
        const count = tracks?.length ?? 0;
        if (count > 0) {
          for (let i = 0; i < count; i++) {
            const t = tracks[i];
            if (t) { t.mode = captionsOn && i === activeCaptionIndex ? 'showing' : 'hidden'; }
          }
        }
      } catch { /* the video can detach while tracks are updating */ }
    };
    const onLoaded = () => refresh();
    v.addEventListener('loadedmetadata', onLoaded);
    // Some browsers fire addtrack when parsing in-band tracks
    try {
      (v.textTracks as any)?.addEventListener?.('addtrack', refresh);
      (v.textTracks as any)?.addEventListener?.('removetrack', refresh);
    } catch {}
    // Initial attempt
    refresh();
    return () => {
      v.removeEventListener('loadedmetadata', onLoaded);
      try {
        (v.textTracks as any)?.removeEventListener?.('addtrack', refresh);
        (v.textTracks as any)?.removeEventListener?.('removetrack', refresh);
      } catch {}
    };
  }, [isFullVideoPlaying, captionsOn, activeCaptionIndex, currentVideoUrl, subtitleTracks]);

  // Sync UI state if user changes captions via native player controls
  useEffect(() => {
    const v = fullVideoRef.current;
    if (!v) { return; }
    const tracks: any = v.textTracks as any;
    const handler = () => {
      if (isProgrammaticCaptionChange.current) { return; }
      try {
        const count = tracks?.length ?? 0;
        if (count === 0) { return; }
        let showing = -1;
        for (let i = 0; i < count; i++) {
          if (tracks[i] && tracks[i].mode === 'showing') { showing = i; break; }
        }
        setCaptionsOn(showing >= 0);
        if (showing >= 0) { setActiveCaptionIndex(showing); }
        try { window.localStorage.setItem('videoCaptionsOn', showing >= 0 ? '1' : '0'); } catch {}
      } catch { /* ignore */ }
    };
    try { tracks?.addEventListener?.('change', handler); } catch {}
    return () => {
      try { tracks?.removeEventListener?.('change', handler); } catch {}
    };
  }, [isFullVideoPlaying, subtitleTracks]);

  const applyCaptionState = (show: boolean, index: number) => {
    const v = videoRef.current;
    const tracks: any = v?.textTracks as any;
    const count = tracks?.length ?? 0;
    const boundedIndex = Math.max(0, index);
    if (!v || count === 0) {
      setCaptionsOn(show);
      setActiveCaptionIndex(boundedIndex);
      try { window.localStorage.setItem('videoCaptionsOn', show ? '1' : '0'); } catch {}
      try {
        if (show) {
          window.localStorage.setItem(storageLangIndexKey, String(boundedIndex));
          const src = (subtitleTracks || [])[boundedIndex]?.src;
          if (src) { window.localStorage.setItem(storageLangSrcKey, src); }
        }
      } catch { /* ignore */ }
      return;
    }
    isProgrammaticCaptionChange.current = true;
    for (let i = 0; i < count; i++) {
      const t = tracks[i];
      if (!t) { continue; }
      // eslint-disable-next-line react-hooks/immutability
      t.mode = (show && i === boundedIndex) ? 'showing' : 'hidden';
    }
    try {
      // Also update <track> default attribute for better browser behavior
      const trackEls = (v.querySelectorAll('track') || []) as any;
      for (let i = 0; i < (trackEls.length || 0); i++) {
        const el = trackEls[i] as HTMLTrackElement;
        if (!el) { continue; }
        if (show && i === boundedIndex) { el.setAttribute('default', ''); }
        else { el.removeAttribute('default'); }
      }
    } catch { /* ignore */ }
    setCaptionsOn(show);
    setActiveCaptionIndex(boundedIndex);
    try { window.localStorage.setItem('videoCaptionsOn', show ? '1' : '0'); } catch {}
    try {
      if (show) {
        window.localStorage.setItem(storageLangIndexKey, String(boundedIndex));
        const src = (subtitleTracks || [])[boundedIndex]?.src;
        if (src) { window.localStorage.setItem(storageLangSrcKey, src); }
      }
    } catch { /* ignore */ }
    setTimeout(() => { isProgrammaticCaptionChange.current = false; }, 0);
    // Also sync PiP document window tracks if used
    try { VideoPlaybackManager.syncTextTracksFrom(v, show, boundedIndex); } catch {}
  };

  const toggleCaptions = () => applyCaptionState(!captionsOn, activeCaptionIndex);

  const changeCaptionLanguage = (index: number) => applyCaptionState(true, index);

  // Restore last selected language for this video when tracks are available
  useEffect(() => {
    if ((subtitleTracks?.length ?? 0) === 0) { return; }
    try {
      const savedSrc = window.localStorage.getItem(storageLangSrcKey);
      let idx = -1;
      if (savedSrc) {
        idx = (subtitleTracks || []).findIndex(t => t?.src === savedSrc);
      }
      if (idx < 0) {
        const savedIdxRaw = window.localStorage.getItem(storageLangIndexKey);
        const len = subtitleTracks?.length ?? 0;
        const parsed = savedIdxRaw !== null ? Number(savedIdxRaw) : NaN;
        if (!Number.isNaN(parsed)) { idx = Math.min(Math.max(0, parsed), Math.max(0, len - 1)); }
      }
      if (idx >= 0 && idx !== activeCaptionIndex) {
        // Do not force captions on; keep current on/off state
        applyCaptionState(captionsOn, idx);
      }
    } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo.id, subtitleTracks]);
  useEffect(() => {
    const v = fullVideoRef.current;
    if (!v) { return; }
    const handlePlay = () => {
      VideoPlaybackManager.requestPlay(v, { preferPiP: VideoPlaybackManager.isPiPActive() });
    };
    v.addEventListener('play', handlePlay);
    return () => {
      v.removeEventListener('play', handlePlay);
    };
  }, [isFullVideoPlaying]);
  useEffect(() => {
    const v = fullVideoRef.current as any;
    if (!v) { return; }
    const handleEnter = () => {
      setIsPiPLocked(true);
      try {
        setPipLockedSrc(v.currentSrc || v.src || currentVideoUrl);
      } catch {
        setPipLockedSrc(currentVideoUrl);
      }
      // Ensure selected track is default + showing for PiP rendering in Chrome
      try {
        const tracks: any = v.textTracks as any;
        const count = tracks?.length ?? 0;
        isProgrammaticCaptionChange.current = true;
        for (let i = 0; i < count; i++) {
          const t = tracks[i];
          if (!t) { continue; }
          t.mode = (captionsOn && i === activeCaptionIndex) ? 'showing' : 'hidden';
        }
        const trackEls = v.querySelectorAll('track');
        for (let i = 0; i < trackEls.length; i++) {
          const el = trackEls[i] as HTMLTrackElement;
          if (captionsOn && i === activeCaptionIndex) { el.setAttribute('default', ''); }
          else { el.removeAttribute('default'); }
        }
        setTimeout(() => { isProgrammaticCaptionChange.current = false; }, 0);
      } catch { /* ignore */ }
    };
    const handleLeave = () => {
      setIsPiPLocked(false);
      setPipLockedSrc(undefined);
      // Keep current captions state when leaving PiP
    };
    v.addEventListener('enterpictureinpicture', handleEnter);
    v.addEventListener('leavepictureinpicture', handleLeave);
    const handleWebkit = () => {
      try {
        const mode = v.webkitPresentationMode;
        if (mode === 'picture-in-picture') { handleEnter(); }
        else { handleLeave(); }
      } catch { /* ignore */ }
    };
    if ('webkitpresentationmodechanged' in v) {
      v.addEventListener('webkitpresentationmodechanged', handleWebkit);
    }
    return () => {
      v.removeEventListener('enterpictureinpicture', handleEnter);
      v.removeEventListener('leavepictureinpicture', handleLeave);
      if ('webkitpresentationmodechanged' in v) {
        v.removeEventListener('webkitpresentationmodechanged', handleWebkit);
      }
    };
  }, [isFullVideoPlaying, currentVideoUrl]);
  const selectZoomImageElement = useCallback(
    (container: HTMLElement | null) => Array
      .from(container?.getElementsByTagName('img') ?? [])
      // Ignore fallback blur images
      .filter((img) => !img.src.startsWith('data:image'))[0]
    , []);

  const refRecipe = useRef<HTMLDivElement>(null);
  const refTriggers = useMemo(() => [
    refMediaRecipe,
    refMediaFilm,
  ], []);
  const {
    isShowingRecipeOverlay,
    toggleRecipeOverlay,
    hideRecipeOverlay,
  } = useRecipeOverlay({
    ref: refRecipe,
    refTriggers,
  });

  const tags = useMemo(() => sortTagsArray(photo.tags, primaryTag), [photo.tags, primaryTag]);

  const mediaCamera = cameraFromMedia(photo);
  const mediaLens = lensFromMedia(photo);
  const { recipeTitle } = photo;

  const showExifContent = shouldShowExifDataForMedia(photo);

  const showCameraContent = showCamera && shouldShowCameraDataForMedia(photo);
  const showLensContent = showLens && shouldShowLensDataForMedia(photo);
  const showTagsContent = tags.length > 0;
  const showRecipeContent = showRecipe && shouldShowRecipeDataForMedia(photo);
  const showFilmContent = showFilm && shouldShowFilmDataForMedia(photo);
  const showVideoLibraryMeta = isVideo && (
    photo.categories.length > 0 ||
    photo.contentType.length > 0 ||
    Boolean(photo.studio) ||
    photo.performers.length > 0
  );
  const showVideoMeta =
    isVideo &&
    (
      photo.durationSeconds ||
      (photo.mediaWidth && photo.mediaHeight) ||
      photo.frameRate ||
      displayTranscodeStatus
    );
  const videoDurationText = formatVideoDuration(photo.durationSeconds);
  const videoFrameRateText = photo.frameRate ? formatVideoFrameRate(photo.frameRate) : undefined;
  const videoResolutionText = photo.mediaWidth && photo.mediaHeight
    ? `${photo.mediaWidth} × ${photo.mediaHeight}`
    : undefined;

  const videoLibraryCategories = useMemo(() => getVideoLibraryLabels(photo.categories), [photo.categories]);
  const videoLibraryContentTypes = useMemo(() => getVideoLibraryLabels(photo.contentType), [photo.contentType]);
  const videoLibraryStudio = photo.studio?.trim();
  const videoLibraryPerformers = useMemo(() => photo.performers
    .map(performer => performer.trim()).filter(Boolean), [photo.performers]);

  useVisibility({ ref, onVisible });

  const hasTitle =
    showTitle &&
    Boolean(photo.title);

  const hasTitleContent =
    hasTitle ||
    Boolean(photo.caption) ||
    showVideoLibraryMeta;
  const hasMetadataAboveDetails = hasTitleContent ||
    showCameraContent || showLensContent || showRecipeContent || showTagsContent;

  const hasMetaContent =
    showCameraContent ||
    showLensContent ||
    showTagsContent ||
    showRecipeContent ||
    showFilmContent ||
    showExifContent ||
    showVideoLibraryMeta;

  const hasNonDateContent =
    hasTitleContent ||
    hasMetaContent;

  const renderMediaLink =
    <MediaLink
      photo={photo}
      sortBy={feedSortBy}
      shuffleSeed={shuffleSeed}
      className="font-bold uppercase grow break-all whitespace-normal"
      prefetch={prefetch}
      rememberAnchor={!broadcastDetailVideoPlayback}
      onNavigateStart={onMediaNavigate}
    />;

  // Restrict width for landscape photos
  // (portrait photos are always height restricted)
  const matteContentWidthForAspectRatio =
    mediaAspectRatio > 3 / 2 + 0.1
      ? 'w-[90%]'
      : mediaAspectRatio >= 1
        ? 'w-[80%]'
        : undefined;

  const onSwipeTouchStart = useCallback((event: TouchEvent) => {
    if (event.touches.length !== 1) {
      swipeStartRef.current = undefined;
      return;
    }
    const touch = event.touches[0];
    const target = event.target as HTMLElement | null;
    const isPlayOverlayTarget = Boolean(
      target?.closest('[data-media-play-overlay="true"]'),
    );
    const isInteractiveTarget = Boolean(
      target?.closest('button, a, input, textarea, select, [role="button"]'),
    ) && !isPlayOverlayTarget;
    const videoElement = target?.closest('video');
    // Reserve gestures starting at either screen edge for browser Back/Forward.
    let ignoreSwipe = isInteractiveTarget ||
      touch.clientX < 24 || touch.clientX > window.innerWidth - 24;

    if (!ignoreSwipe && videoElement) {
      const rect = videoElement.getBoundingClientRect();
      const disabledHeight = Math.max(
        SWIPE_DISABLED_VIDEO_BOTTOM_HEIGHT,
        rect.height * SWIPE_DISABLED_VIDEO_BOTTOM_RATIO,
      );
      const distanceFromBottom = rect.bottom - touch.clientY;
      ignoreSwipe = distanceFromBottom <= disabledHeight;
    }

    swipeStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      isHorizontal: false,
      ignoreSwipe,
    };
  }, []);

  const onSwipeTouchMove = useCallback((event: TouchEvent) => {
    const start = swipeStartRef.current;
    if (!start || start.ignoreSwipe || event.touches.length !== 1) { return; }

    const touch = event.touches[0];
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    const absX = Math.abs(deltaX);
    const absY = Math.abs(deltaY);

    if (
      !start.isHorizontal &&
      absX >= SWIPE_NAVIGATION_LOCK_DISTANCE &&
      absX > absY * 1.2
    ) {
      start.isHorizontal = true;
    }

    if (start.isHorizontal) {
      event.preventDefault();
    }
  }, []);

  const onSwipeTouchEnd = useCallback((event: TouchEvent) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = undefined;
    if (!start || start.ignoreSwipe || event.changedTouches.length !== 1) {
      return;
    }

    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;

    if (
      Math.abs(deltaX) < SWIPE_NAVIGATION_DISTANCE ||
      Math.abs(deltaY) > SWIPE_NAVIGATION_VERTICAL_TOLERANCE ||
      Math.abs(deltaY) > Math.abs(deltaX) * 0.8
    ) {
      return;
    }

    const { previous, next } = resolvedSwipePaths.current?.source === swipeWarmup
      ? resolvedSwipePaths.current : swipeWarmup;
    if (deltaX < 0 && next) {
      setNextMediaAnimation?.(SWIPE_ANIMATION_LEFT);
      announceDetailNavigationStart('next');
      router.push(next, { scroll: false });
    } else if (deltaX > 0 && previous) {
      setNextMediaAnimation?.(SWIPE_ANIMATION_RIGHT);
      announceDetailNavigationStart('previous');
      router.push(previous, { scroll: false });
    }
  }, [
    router,
    setNextMediaAnimation,
    swipeWarmup,
  ]);

  const renderLargeMedia =
    <div
      ref={ref}
      className={clsx(
        'relative',
        'touch-pan-y',
        areMediaMatted && 'flex items-center justify-center',
        // Always specify height to ensure fallback doesn't collapse
        areMediaMatted && 'h-[90%]',
        areMediaMatted && matteContentWidthForAspectRatio,
      )}
      onTouchStart={onSwipeTouchStart}
      onTouchMove={onSwipeTouchMove}
      onTouchEnd={onSwipeTouchEnd}
      onTouchCancel={() => {
        swipeStartRef.current = undefined;
      }}
    >
      {showZoomControls
        ? <ZoomControls
          ref={refZoomControls}
          selectImageElement={selectZoomImageElement}
          onKeyboardCommandsChange={setShouldRespondToKeyboardCommands}
          {...{ isEnabled: showZoomControls, shouldZoomOnFKeydown }}
        >
          {shouldLoadPreviewImage
            ? <ImageLarge
              className={clsx(areMediaMatted && 'h-full')}
              classNameImage={clsx(areMediaMatted &&
                'object-contain w-full h-full')}
              alt={altTextForMedia(photo)}
              src={photo.url}
              aspectRatio={photo.aspectRatio}
              blurDataURL={photo.blurData}
              blurCompatibilityMode={doesMediaNeedBlurCompatibility(photo)}
              loading={eagerMediaImage ? 'eager' : 'lazy'}
              observeImageResize={eagerMediaImage}
              fetchPriority={imageFetchPriority}
              showLoadingIndicator
            />
            : <div
              className="w-full bg-black/5"
              style={{ aspectRatio: mediaAspectRatio }}
            />}
        </ZoomControls>
        : <div className={clsx(
          'relative w-full',
          !isVideo && 'h-full',
          areMediaMatted && 'flex items-center justify-center',
        )}
        style={isVideo ? { aspectRatio: mediaAspectRatio } : undefined}>
          {isVideo
            ? <>
                {(
                  posterSrc && shouldLoadVideoPoster && !hasPosterFailed
                    ? <div
                      key={`poster-${photo.id}`}
                      className={clsx('absolute inset-0', showDetailPoster ? 'z-10' : 'z-0')}
                    >
                      <ImageLarge
                        key={useDirectPoster ? activePosterSrc : 'optimized'}
                        className="h-full w-full"
                        classNameFallback="bg-black"
                        classNameImage={clsx(
                          'h-full w-full',
                          areMediaMatted ? 'object-contain' : 'object-cover',
                          'rounded-md',
                        )}
                        src={activePosterSrc ?? posterSrc}
                        // Reuse the generated poster the grid already fetched.
                        unoptimized={useDirectPoster}
                        fallbackToUnoptimized={!preferDirectPoster}
                        aspectRatio={mediaAspectRatio}
                        alt={altTextForMedia(photo)}
                        blurDataURL={photo.blurData}
                        loading={eagerMediaImage ? 'eager' : 'lazy'}
                        observeImageResize={eagerMediaImage}
                        fetchPriority={imageFetchPriority}
                        onLoad={() => {
                          if (useDirectPoster && activePosterSrc === posterSrc) { rememberGridPoster(posterSrc); }
                          if (preloadFullVideoDownload && (priority || isInPreloadRange)) { prewarmFullVideoDownload(); }
                        }}
                        onError={() => {
                          if (useDirectPoster) {
                            const failedUrl = activePosterSrc ?? posterSrc;
                            forgetGridPoster(posterSrc, failedUrl);
                            setPosterFailure({ source: posterSrc, stage: failedUrl === posterSrc ? 'direct' : 'recent' });
                          } else if (!photo.blurData) {
                            setPosterFailure({ source: posterSrc, stage: 'final' });
                          }
                        }}
                      />
                    </div>
                    : <div
                      key={`poster-fallback-${photo.id}`}
                      className={clsx(
                        'absolute inset-0 max-h-full w-full rounded-md bg-black',
                        showDetailPoster ? 'z-10' : 'z-0',
                      )}
                    />
                )}
                {(shouldKeepPreviewVideo || isFullVideoPlaying) &&
                  ([
                    ...(shouldKeepPreviewVideo ? ['preview'] : []),
                    ...(isFullVideoPlaying ? ['full'] : []),
                  ] as const).map(mode => {
                    const isFullVideoElement = mode === 'full';
                    return <video
                    ref={isFullVideoElement
                      ? setFullVideoElementRef
                      : setPreviewVideoElementRef}
                    className={clsx(
                      isFullVideoElement
                        ? 'absolute inset-0 z-20 w-full h-full'
                        : clsx('relative max-h-full w-full', showDetailPoster ? 'z-0' : 'z-10'),
                      areMediaMatted ? 'object-contain' : 'object-cover',
                      'rounded-md bg-black',
                      !isFullVideoElement &&
                        'transition-opacity duration-150',
                      !isFullVideoElement &&
                        !broadcastDetailVideoPlayback &&
                        !(isAutomaticPreviewReady ||
                          (shouldPlayStartupPreview && hasDecodedPreviewFrame)) &&
                        'opacity-0',
                      isFullVideoElement && !isFullVideoFrameReady &&
                        !needsManualFullVideoPlay && 'opacity-0 pointer-events-none',
                    )}
                    key={[
                      'video',
                      photo.id,
                      mode,
                    ].join('-')}
                    src={isFullVideoElement
                      ? fullVideoSourceUrl
                      : isPiPLocked
                        ? (pipLockedSrc ?? automaticPreviewSrc)
                        : automaticPreviewSrc}
                    style={{ aspectRatio: mediaAspectRatio }}
                    playsInline
                    autoPlay={!isFullVideoElement && shouldPlayAutomaticPreview}
                    muted={!isFullVideoElement}
                    loop={!isFullVideoElement}
                    controls={isFullVideoElement}
                    controlsList="nodownload noplaybackrate"
                    onContextMenu={(e) => e.preventDefault()}
                    onPlay={() => {
                      if (isFullVideoElement) {
                        setIsWaitingForMainVideo(true);
                        setNeedsManualFullVideoPlay(false);
                      }
                    }}
                    onPause={() => {
                      if (isFullVideoElement) {
                        setIsWaitingForMainVideo(false);
                        setIsMainVideoActuallyPlaying(false);
                      }
                    }}
                    onEnded={() => {
                      if (isFullVideoElement) { setIsWaitingForMainVideo(false); }
                      setIsMainVideoActuallyPlaying(false);
                    }}
                    onWaiting={event => {
                      if (isFullVideoElement && !event.currentTarget.paused) {
                        setIsWaitingForMainVideo(true);
                      }
                    }}
                    preload="auto"
                    onLoadStart={() => {
                      if (isFullVideoElement) {
                        setIsFullVideoFrameReady(false);
                      }
                      if (!isFullVideoElement) {
                        previewRecovery.onLoadStart();
                        setHasDecodedPreviewFrame(false);
                        setReadyPreviewSrc(undefined);
                      }
                    }}
                    onLoadedData={() => {
                      if (isFullVideoElement) { setIsFullVideoFrameReady(true); }
                      if (!isFullVideoElement && automaticPreviewSrc) {
                        previewRecovery.onLoadedData(markPreviewFrameReady());
                      }
                    }}
                    onCanPlay={() => {
                      if (isFullVideoElement) { setIsFullVideoFrameReady(true); }
                      else if (automaticPreviewSrc) {
                        markPreviewFrameReady();
                        previewRecovery.onCanPlay();
                      }
                    }}
                    onProgress={() => {
                      if (!isFullVideoElement) { previewRecovery.onProgress(); }
                    }}
                    onPlaying={() => {
                      if (isFullVideoElement) {
                        if (broadcastDetailVideoPlayback && !hasStartedMainVideoPlayback &&
                          Date.now() >= deferDetailWarmupsUntil.current && compatibilityPlaybackUrl) {
                          warmFullVideoDownload(
                            shouldUseCompatibilityPlayback ? photo.url : compatibilityPlaybackUrl,
                            !shouldUseCompatibilityPlayback,
                            'low',
                          );
                        }
                        setIsFullVideoFrameReady(true);
                        setHasStartedMainVideoPlayback(true);
                        setIsMainVideoActuallyPlaying(true);
                        setIsWaitingForMainVideo(false);
                        setNeedsManualFullVideoPlay(false);
                        previewVideoRef.current?.pause();
                      }
                      if (!isFullVideoElement && automaticPreviewSrc) {
                        markPreviewFrameReady();
                        previewRecovery.onPlaying();
                        previewSource.onPlaying();
                      }
                    }}
                    onStalled={() => {
                      if (!isFullVideoElement) { previewRecovery.onStalled(); }
                    }}
                    onError={event => {
                      if (isFullVideoElement) {
                        recoverFullVideoPlayback(event.currentTarget);
                      } else {
                        setHasDecodedPreviewFrame(false);
                        setReadyPreviewSrc(undefined);
                        previewRecovery.onError();
                      }
                    }}
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget as HTMLVideoElement;
                      if (isFullVideoElement) {
                        const renewal = pendingRenewalResume.current;
                        if (renewal && renewal.attempt !== fullVideoAttemptRef.current) {
                          pendingRenewalResume.current = undefined;
                        } else if (renewal && v.getAttribute('src') === renewal.source) {
                          pendingRenewalResume.current = undefined;
                          try { v.currentTime = renewal.time; } catch {}
                          if (renewal.wasPlaying) { void v.play().catch(() => undefined); }
                        }
                        if (fullVideoResumeTime.current > 0) {
                          try { v.currentTime = fullVideoResumeTime.current; } catch {}
                          fullVideoResumeTime.current = 0;
                        }
                        if (pipRequested.current) {
                          pipRequested.current = false;
                          void toggleFullVideoPiP(v);
                        }
                      }
                      // Apply caption mode when tracks are present
                      try {
                        const tracks = v.textTracks;
                        if (tracks && tracks.length > 0) {
                          for (let i = 0; i < tracks.length; i++) {
                            // Previews never need text tracks.
                            if (!isFullVideoElement) {
                              (tracks[i] as any).mode = 'disabled';
                              continue;
                            }
                            (tracks[i] as any).mode =
                              captionsOn && i === activeCaptionIndex
                                ? 'showing'
                                : 'hidden';
                          }
                        }
                      } catch {}
                    }}
                  >
                    {isFullVideoElement && subtitleTracks && (() => {
                    // Attach only manifest-backed tracks. A fabricated fallback
                    // makes native players expose a captions menu whose file
                    // does not exist for multi-track media.
                    const tracks = subtitleTracks;
                    return <>
                      {tracks.map((t: any, i: number) => (
                        <track
                          key={`${t.src}-${i}`}
                          kind="captions"
                          src={t.src}
                          srcLang={t.lang}
                          label={t.label || t.lang}
                          {...(captionsOn && i === activeCaptionIndex
                            ? { default: true }
                            : {})}
                        />
                      ))}
                    </>;
                  })()}
                  Sorry, your browser does not support embedded videos.
                  </video>;
                  })}
                </>
            : shouldLoadPreviewImage
              ? <ImageLarge
              className={clsx(areMediaMatted && 'h-full')}
              classNameImage={clsx(areMediaMatted &&
                'object-contain w-full h-full')}
              alt={altTextForMedia(photo)}
              src={photo.url}
              aspectRatio={photo.aspectRatio}
              blurDataURL={photo.blurData}
              blurCompatibilityMode={doesMediaNeedBlurCompatibility(photo)}
              loading={eagerMediaImage ? 'eager' : 'lazy'}
              observeImageResize={eagerMediaImage}
              fetchPriority={imageFetchPriority}
              showLoadingIndicator
            />
              : <div
                className="w-full bg-black/5"
                style={{ aspectRatio: mediaAspectRatio }}
              />}
          {/* Removed top-left video label */}
          {isVideo && isPiPLocked && !isFullVideoPlaying && currentVideoUrl && (
            <video
              className={clsx(
                'absolute inset-0 w-full h-full',
                areMediaMatted ? 'object-contain' : 'object-cover',
                'rounded-md bg-black pointer-events-none',
              )}
              src={currentVideoUrl}
              playsInline
              autoPlay
              muted
              loop
              controlsList="nodownload noplaybackrate"
              onContextMenu={(e) => e.preventDefault()}
              preload="metadata"
            />
          )}
          {isVideo && (isStartingFullVideo || isFullVideoBuffering) && !isVideoZoomOpen &&
            <FullVideoLoadingStatus buffering={isFullVideoBuffering} />}
          {isVideo && needsManualFullVideoPlay && isFullVideoPlaying &&
            !hasStartedMainVideoPlayback &&
            <div role="status" className="pointer-events-none absolute inset-x-0 bottom-14 z-30 flex justify-center">
              <span className="rounded bg-black/75 px-3 py-1 text-sm text-white">
                Press play in the video controls to start.
              </span>
            </div>}
          {isVideo && needsManualPiP && isFullVideoPlaying &&
            <div role="status" className="pointer-events-none absolute inset-x-0 top-4 z-30 flex justify-center">
              <span className="rounded bg-black/75 px-3 py-1 text-sm text-white">
                Picture in Picture did not open. Select Picture in Picture to retry.
              </span>
            </div>}
          {isVideo && hasFullVideoPlaybackError && !isFullVideoPlaying &&
            <div role="status" className="pointer-events-none absolute inset-x-0 bottom-4 z-30 flex justify-center">
              <span className="rounded bg-black/75 px-3 py-1 text-sm text-white">
                Video could not play. Select Retry video to try again.
              </span>
            </div>}
          {isVideo && !isFullVideoPlaying && (
            <button
              type="button"
              data-media-play-overlay="true"
              aria-label={hasFullVideoPlaybackError ? 'Retry video' : 'Play video'}
              disabled={isPreparingFullVideo}
              className={clsx(
                'absolute inset-0 grid place-items-center',
                'z-20',
                'bg-black/0 hover:bg-black/10 focus:bg-black/10 transition-colors',
                'cursor-pointer',
              )}
              onPointerEnter={event => {
                if (event.pointerType === 'mouse') { warmPreferredFullVideoDownload(); }
              }}
              onPointerDown={event => {
                // A finger or pen landing on the overlay can start a scroll.
                // Wait for the click to distinguish a tap from a gesture.
                if (event.pointerType === 'mouse') { warmPreferredFullVideoDownload(); }
              }}
              onClick={async () => {
                if (isPreparingFullVideo) { return; }
                setIsPreparingFullVideo(true);
                try {
                  const { video, useCompatibility } = startFullVideo();
                  if (!video) { return; }
                  const attempt = fullVideoAttemptRef.current;
                  const playback = VideoPlaybackManager.requestPlay(video, {
                    preferPiP: VideoPlaybackManager.isPiPActive(),
                    preserveVideoUntilPlaying: previewVideoRef.current,
                  });
                  // The player is already requesting the chosen source. Warm
                  // only its fallback after play starts in the input event.
                  if (!broadcastDetailVideoPlayback && compatibilityPlaybackUrl) {
                    warmFullVideoDownload(
                      useCompatibility ? photo.url : compatibilityPlaybackUrl,
                      !useCompatibility,
                      'low',
                    );
                  }
                  const result = await playback;
                  if (result !== 'playing') {
                    handleFullVideoPlayFailure(
                      video, attempt, result === 'blocked',
                    );
                  }
                } finally {
                  setIsPreparingFullVideo(false);
                }
              }}
            >
              <span className={clsx(
                'inline-flex items-center justify-center rounded-full',
                'bg-black/70 text-white w-16 h-16',
                isPreparingFullVideo && 'animate-pulse',
              )}>
                <LuPlay size={28} />
              </span>
            </button>
          )}
        </div>}
      <div className={clsx(
        'absolute inset-0',
        'flex items-center justify-center',
        // Allow clicks to pass through to zoom controls
        // when not showing recipe overlay
        !(isShowingRecipeOverlay || shouldDebugRecipeOverlays) &&
          'pointer-events-none',
      )}>
        <AnimatePresence>
          {(isShowingRecipeOverlay || shouldDebugRecipeOverlays) &&
            photo.recipeData &&
            photo.film &&
              <MediaRecipeOverlay
                ref={refRecipe}
                title={photo.recipeTitle}
                data={photo.recipeData}
                film={photo.film}
                iso={photo.isoFormatted}
                exposure={photo.exposureCompensationFormatted}
                onClose={hideRecipeOverlay}
              />}
        </AnimatePresence>
      </div>
    </div>;

  const renderAdminMenu = (handlesQuickEditShortcut = false) =>
    <AdminMediaMenu {...{
      photo,
      revalidateMedia,
      includeFavorite: includeFavoriteInAdminMenu,
      ariaLabel: `Admin menu for '${titleForMedia(photo)}' photo`,
      showKeyCommands: showAdminKeyCommands,
      enableQuickEditShortcut: showAdminKeyCommands && handlesQuickEditShortcut,
      classNameButton: 'md:[&>svg]:-translate-y-px',
    }} />;

  const largeMediaContainerClassName = clsx(
    areMediaMatted && 'flex items-center justify-center aspect-3/2',
    // Matte theme colors defined in root layout
    areMediaMatted && (MATTE_COLOR
      ? 'bg-(--matte-bg)'
      : 'bg-gray-100'),
    areMediaMatted && (MATTE_COLOR_DARK
      ? 'dark:bg-(--matte-bg-dark)'
      // Only specify dark background when MATTE_COLOR is not configured
      : !MATTE_COLOR && 'dark:bg-gray-700/30'),
  );
  const shouldWrapInLink = !showZoomControls && !isVideo;
  const hideFavoriteButton = isVideo && hasStartedMainVideoPlayback;

  const renderMediaWithFavorite = (media: ReactNode) =>
    <div
      className="relative"
      data-media-id={photo.id}
    >
      {media}
    </div>;

  const renderMetadataFavorite =
    <PersonalFavoriteButton
      mediaId={photo.id}
      hidden={hideFavoriteButton}
      inline
      className="size-7 items-start!"
    />;
  const renderDesktopMetadataActions = (className: string) =>
    <div className={clsx(
      'hidden items-start gap-1 md:flex [&:not(:has(>button:not(.hidden)))]:hidden!',
      className,
    )}>
      {renderMetadataFavorite}
      {/* The detail page renders two responsive menus. Only one owns Q. */}
      {renderAdminMenu(true)}
    </div>;

  return (
    <>
      <AppGrid
        containerRef={ref}
        className={className}
        contentMain={showZoomControls
          ? renderMediaWithFavorite(<div className={largeMediaContainerClassName}>
            {renderLargeMedia}
          </div>)
          : shouldWrapInLink
            ? renderMediaWithFavorite(<Link
              href={pathForMedia({ photo, sortBy: feedSortBy, shuffleSeed })}
              className={largeMediaContainerClassName}
              prefetch={prefetch}
              onNavigate={() => {
                onMediaNavigate?.();
                if (!broadcastDetailVideoPlayback) {
                  rememberMediaScrollPosition(photo.id);
                }
              }}
            >
              {renderLargeMedia}
            </Link>)
            : renderMediaWithFavorite(<div className={largeMediaContainerClassName}>
              {renderLargeMedia}
            </div>)}
        classNameSide="relative"
        sideHiddenOnMobile={false}
        contentSide={
          <div className="md:absolute inset-0 max-md:-mt-1">
            <MaskedScroll
              className="sticky top-4 self-start"
              observeMask={Boolean(priority) || isInPreloadRange}
            >
              <DivDebugBaselineGrid className={clsx(
                'relative',
                'grid grid-cols-2 md:grid-cols-1',
                'gap-x-0.5 sm:gap-x-1 gap-y-baseline',
                'mb-6 md:mb-4',
              )}>
                {!hasTitle && renderDesktopMetadataActions('absolute right-0 top-0')}
                {/* Meta */}
                <div className={clsx(
                  'pr-3 md:pr-7',
                  !hasMetadataAboveDetails && 'md:[&:not(:has(a))]:hidden',
                )}>
                  {hasTitle &&
                    <div className={clsx(
                      'md:flex md:items-start md:gap-x-2',
                      'md:[&:has(>div>button:not(.hidden))]:-mr-7',
                    )}>
                      <div className="min-w-0 flex-1">
                        {showTitleAsH1 ? <h1>{renderMediaLink}</h1> : renderMediaLink}
                      </div>
                      {renderDesktopMetadataActions('h-0 shrink-0')}
                    </div>}
                  <div className={clsx(
                    'space-y-baseline',
                    hasTitle && !showTitleAsH1 && 'mt-1',
                  )}>
                    {showVideoLibraryMeta &&
                      <div className="space-y-1">
                        {videoLibraryCategories.length > 0 &&
                          <div className={clsx(
                            'flex flex-wrap gap-x-3 gap-y-1',
                            (
                              videoLibraryStudio ||
                              videoLibraryPerformers.length > 0 ||
                              videoLibraryContentTypes.length > 0
                            ) && 'mb-2',
                          )}>
                            {videoLibraryCategories.map(({ value, label }) =>
                              <MediaCategory
                                key={value}
                                category={value}
                                label={label}
                                contrast="medium"
                                hoverType="none"
                                className="shrink-0"
                              />)}
                          </div>}
                        {(videoLibraryStudio ||
                          videoLibraryPerformers.length > 0 ||
                          videoLibraryContentTypes.length > 0) &&
                          <div className="flex flex-wrap gap-x-3 gap-y-1">
                            {videoLibraryStudio &&
                              <MediaStudio
                                studio={videoLibraryStudio}
                                contrast="medium"
                                hoverType="none"
                                className="shrink-0"
                              />}
                            {videoLibraryPerformers.map(performer =>
                              <MediaPerformer
                                key={performer}
                                performer={performer}
                                contrast="medium"
                                hoverType="none"
                                className="shrink-0"
                              />)}
                            {videoLibraryContentTypes.map(({ value, label }) =>
                              <MediaContentType
                                key={value}
                                contentType={value}
                                label={label}
                                contrast="medium"
                                hoverType="none"
                                className="shrink-0"
                              />)}
                          </div>}
                      </div>}
                    {photo.caption &&
                    <div className="uppercase">
                      {photo.caption}
                    </div>}
                    {(
                      showCameraContent ||
                    showLensContent ||
                    showRecipeContent ||
                    showTagsContent ||
                    isUserSignedIn
                    ) &&
                    <div className={clsx(
                      !showCameraContent && !showLensContent && !showRecipeContent &&
                        !showTagsContent && '[&:not(:has(a))]:hidden',
                    )}>
                      {(showCameraContent || showLensContent) &&
                        <div className="flex flex-col *:self-start">
                          {showCameraContent &&
                            <MediaCamera
                              camera={mediaCamera}
                              contrast="medium"
                              prefetch={prefetchRelatedLinks}
                            />}
                          {showLensContent &&
                            <MediaLens
                              lens={mediaLens}
                              contrast="medium"
                              prefetch={prefetchRelatedLinks}
                            />}
                        </div>}
                      {showRecipeContent && recipeTitle &&
                        <MediaRecipe
                          ref={refMediaRecipe}
                          recipe={recipeTitle}
                          contrast="medium"
                          prefetch={prefetchRelatedLinks}
                          toggleRecipeOverlay={toggleRecipeOverlay}
                          isShowingRecipeOverlay={isShowingRecipeOverlay}
                        />}
                      {(showTagsContent || isUserSignedIn) &&
                        <MediaTags
                          tags={tags}
                          prefix={<PersonalFavoriteBadge mediaId={photo.id} />}
                          contrast="medium"
                          prefetch={prefetchRelatedLinks}
                        />}
                    </div>}
                  </div>
                </div>
                {/* EXIF Data */}
                <div className={clsx(
                  'space-y-baseline',
                  !hasTitleContent && 'md:pr-7',
                  )}>
                  <div className="float-end flex flex-col items-center gap-1 md:hidden">
                    {renderMetadataFavorite}
                    {renderAdminMenu()}
                  </div>
                  {showVideoMeta &&
                  <ul className="text-medium space-y-1">
                    {videoDurationText &&
                      <li>
                        Duration · {videoDurationText}
                      </li>}
                    {videoResolutionText &&
                      <li>
                        Resolution · {videoResolutionText}
                      </li>}
                    {videoFrameRateText &&
                      <li>
                        Frame Rate · {videoFrameRateText} fps
                      </li>}
                    {displayTranscodeStatus &&
                      <li>
                        Status · {displayTranscodeStatus}
                        {photo.transcodeError &&
                          <Tooltip content={photo.transcodeError} sideOffset={4}>
                            <span className="ml-1 text-error underline decoration-dotted cursor-help">
                              Details
                            </span>
                          </Tooltip>}
                      </li>}
                  </ul>}
                  {showExifContent &&
                  <>
                    <ul className="text-medium">
                      <li>
                        {photo.focalLength &&
                          <Link
                            href={pathForFocalLength(photo.focalLength)}
                            className="hover:text-main active:text-medium"
                          >
                            {photo.focalLengthFormatted}
                          </Link>}
                        {(
                          photo.focalLengthIn35MmFormatFormatted &&
                          // eslint-disable-next-line max-len
                          photo.focalLengthIn35MmFormatFormatted !== photo.focalLengthFormatted
                        ) &&
                          <>
                            {' '}
                            <Tooltip
                              content={appText.tooltip['35mm']}
                              sideOffset={3}
                              supportMobile
                            >
                              <span
                                className={clsx(
                                  'text-extra-dim',
                                  'decoration-dotted underline-offset-[3px]',
                                  'hover:underline',
                                )}
                              >
                                {photo.focalLengthIn35MmFormatFormatted}
                              </span>
                            </Tooltip>
                          </>}
                      </li>
                      <li>{photo.fNumberFormatted}</li>
                      <li>{photo.exposureTimeFormatted}</li>
                      <li>{photo.isoFormatted}</li>
                      <li>{photo.exposureCompensationFormatted ?? '0ev'}</li>
                    </ul>
                    {showFilmContent && photo.film &&
                      <MediaFilm
                        ref={refMediaFilm}
                        film={photo.film}
                        prefetch={prefetchRelatedLinks}
                        {...photo.recipeData && !photo.recipeTitle && {
                          toggleRecipeOverlay,
                          isShowingRecipeOverlay,
                        }}
                      />}
                  </>}
                  <div className={clsx(
                    'flex gap-x-3 gap-y-baseline',
                    'md:flex-col flex-wrap',
                    'md:justify-normal',
                  )}>
                    <MediaDate
                      photo={photo}
                      className={clsx(
                        'text-medium',
                        // Prevent collision with admin button
                        !hasNonDateContent && isUserSignedIn && 'md:pr-7',
                      )}
                      // 'createdAt' is a naive datetime which does not require
                      // a timezone and will not cause server/client mismatch
                      timezone={null}
                      hideTime={!SHOW_TAKEN_AT_TIME}
                    />
                    <div className={clsx(
                      'flex gap-1 translate-y-[0.5px]',
                      'translate-x-[-2.5px]',
                      'relative z-10',
                    )}>
                      {showZoomControls ?
                        <LoaderButton
                          tooltip={appText.tooltip.zoom}
                          icon={<LuExpand size={15} />}
                          onClick={() => refZoomControls.current?.open()}
                          styleAs="link"
                          className="text-medium translate-y-[0.25px]"
                          hideFocusOutline
                        />
                        : isVideo &&
                        <LoaderButton
                          ref={videoZoomTriggerRef}
                          aria-label="Expand video"
                          tooltip={appText.tooltip.zoom}
                          icon={<LuExpand size={15} />}
                          onClick={() => {
                            const video = videoRef.current;
                            if (video) {
                              setZoomStartTime(isFullVideoPlaying ? video.currentTime || 0 : 0);
                              setLastInlineWasPlaying(
                                !video.paused && !video.ended,
                              );
                              try { video.pause(); } catch {}
                            } else {
                              setZoomStartTime(undefined);
                              setLastInlineWasPlaying(false);
                            }
                            setZoomSource(isFullVideoPlaying
                              ? { url: fullVideoSourceUrl, useCompatibility: shouldUseCompatibilityPlayback }
                              : getPlaybackSource());
                            if (!isFullVideoPlaying) { readCaptionPreference(); }
                            setIsVideoZoomOpen(true);
                          }}
                          styleAs="link"
                          className="text-medium translate-y-[0.25px]"
                        />}
                      {isVideo && (
                        <MediaPictureInPictureButton
                          onClick={async () => {
                            const video = isFullVideoPlaying
                              ? fullVideoRef.current
                              : startFullVideo().video;
                            if (!video) { return; }
                            setNeedsManualPiP(false);
                            if (VideoPlaybackManager.supportsDocumentPiP() ||
                              video.readyState >= HTMLMediaElement.HAVE_METADATA) {
                              await toggleFullVideoPiP(video);
                              return;
                            }
                            // Native PiP needs metadata. Begin inline playback
                            // in the original tap and open as soon as it loads.
                            pipRequested.current = true;
                            const attempt = fullVideoAttemptRef.current;
                            const result = await VideoPlaybackManager.requestPlay(video);
                            if (result !== 'playing') {
                              handleFullVideoPlayFailure(
                                video, attempt, result === 'blocked',
                              );
                            }
                          }}
                        />
                      )}
                      {shouldShare &&
                      <ShareButton
                        tooltip={appText.tooltip.shareMedia}
                        photo={photo}
                        recent={shouldShareRecents
                          ? recent
                          : undefined}
                        year={shouldShareYear
                          ? year
                          : undefined}
                        album={shouldShareAlbum
                          ? album
                          : undefined}
                        tag={shouldShareTag
                          ? primaryTag
                          : undefined}
                        camera={shouldShareCamera
                          ? mediaCamera
                          : undefined}
                        lens={shouldShareLens
                          ? mediaLens
                          : undefined}
                        film={shouldShareFilm
                          ? photo.film
                          : undefined}
                        recipe={shouldShareRecipe
                          ? recipeTitle
                          : undefined}
                        focal={shouldShareFocalLength
                          ? photo.focalLength
                          : undefined}
                        prefetch={prefetchRelatedLinks}
                      />}
                      {isVideo && (subtitleTracks?.length ?? 0) > 0 && (
                        <LoaderButton
                          tooltip={captionsOn ? 'Hide Subtitles' : 'Show Subtitles'}
                          icon={captionsOn
                            ? <LuCaptions size={15} />
                            : <LuCaptionsOff size={15} />}
                          onClick={toggleCaptions}
                          styleAs="link"
                          className="text-medium translate-y-[0.25px]"
                          hideFocusOutline
                        />
                      )}
                      {isVideo && (subtitleTracks?.length ?? 0) >= 1 && (
                        <div className="relative overflow-visible">
                          <button
                            type="button"
                            aria-label="Subtitle language"
                            className={clsx(
                              'inline-flex h-5 max-w-28 items-center gap-0.5',
                              'truncate rounded px-1 text-xs leading-none',
                              'text-medium -translate-y-px',
                              'hover:underline focus:outline-none',
                            )}
                            ref={langBtnRef}
                            onClick={() => {
                              setIsLangMenuOpen(v => {
                                const next = !v;
                                if (next) { setLangMenuIgnoreUntil(Date.now() + 250); }
                                return next;
                              });
                              try {
                                const r = langBtnRef.current?.getBoundingClientRect();
                                if (r) { setLangMenuRect({ top: r.bottom - 2, left: r.right, width: r.width }); }
                              } catch {}
                            }}
                          >
                            {(() => {
                              const t = (subtitleTracks || [])[activeCaptionIndex];
                              return (t?.label || t?.lang || `Track ${activeCaptionIndex + 1}`);
                            })()}
                            {isLangMenuOpen
                              ? <LuChevronUp className="shrink-0" size={12} />
                              : <LuChevronDown className="shrink-0" size={12} />}
                          </button>
                          {isLangMenuOpen && langMenuRect && typeof document !== 'undefined' && createPortal(
                            <div
                              className={clsx(
                                'z-[2000] min-w-[136px] max-h-24',
                                'overflow-auto overscroll-contain rounded',
                                'bg-main p-1 text-xs shadow-md',
                              )}
                              data-subtitle-lang-menu
                              style={{ position: 'fixed', top: langMenuRect.top, left: Math.max(8, langMenuRect.left - 160) }}
                            >
                              {(subtitleTracks || []).map((t: any, i: number) => (
                                <button
                                  key={`${t.src}-${i}`}
                                  type="button"
                                  className={clsx(
                                    'block w-full text-left px-2 py-1 rounded',
                                    i === activeCaptionIndex ? 'bg-gray-100 dark:bg-gray-800' : 'hover:bg-gray-100 dark:hover:bg-gray-800',
                                  )}
                                  onClick={() => {
                                    if (Date.now() < langMenuIgnoreUntil) { return; }
                                    changeCaptionLanguage(i);
                                    setIsLangMenuOpen(false);
                                  }}
                                >
                                  {t.label || t.lang || `Track ${i + 1}`}
                                </button>
                              ))}
                            </div>,
                            document.body,
                          )}
                        </div>
                      )}
                      {ALLOW_PUBLIC_DOWNLOADS && !isVideo &&
                      <DownloadButton
                        className="translate-y-[0.5px] md:translate-y-0"
                        photo={photo}
                      />}
                    </div>
                  </div>
                </div>
              </DivDebugBaselineGrid>
            </MaskedScroll>
          </div>}
      />
      {isVideo && isVideoZoomOpen && zoomSource &&
      <VideoZoomOverlay
        onClose={() => setIsVideoZoomOpen(false)}
        returnFocusRef={videoZoomTriggerRef}
        videoUrl={photo.url}
        playbackUrl={zoomSource.url}
        usingCompatibility={zoomSource.useCompatibility}
        manifestUrl={fullVideoManifestUrl}
        mediaId={photo.id}
        compatibilityUrl={fullVideoCompatibilityUrl}
        posterUrl={posterSrc ?? undefined}
        onPlayManaged={async (videoEl) => {
          await VideoPlaybackManager.requestPlay(videoEl, { preferPiP: VideoPlaybackManager.isPiPActive() });
        }}
        startTime={zoomStartTime}
        captionsOn={captionsOn}
        subtitleTracks={subtitleTracks ?? undefined}
        activeCaptionIndex={activeCaptionIndex}
        onCloseWithTime={(currentTime) => {
          const v = fullVideoRef.current;
          if (!v) { return; }
          try { v.currentTime = currentTime; } catch {}
          if (lastInlineWasPlaying) {
            void VideoPlaybackManager.requestPlay(v, {
              preferPiP: VideoPlaybackManager.isPiPActive(),
            });
          }
        }}
      />}
    </>
  );
});

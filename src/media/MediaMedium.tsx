'use client';

import usePreviewSourceRecovery from './usePreviewSourceRecovery';

import {
  Media,
  altTextForMedia,
  doesMediaNeedBlurCompatibility,
  getMediaPosterUrl,
  getMediaPreviewUrl,
  getMediaAspectRatio,
  isVideoMedia,
} from '.';
import { MediaSetCategory } from '../category';
import ImageMedium from '@/components/image/ImageMedium';
import { isImageLoaded } from '@/components/image/image-loading';
import { clsx } from 'clsx/lite';
import { pathForMedia } from '@/app/path';
import { useRouter } from 'next/navigation';
import { memo, useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import useVisibility from '@/utility/useVisibility';
import LinkWithStatus from '@/components/LinkWithStatus';
import Spinner from '@/components/Spinner';
import MediaColors from './color/MediaColors';
import useVideoPreviewLifecycle from './video-preview-lifecycle';
import useMediaPreload from './useMediaPreload';
import InlineVideoPreview from './InlineVideoPreview';
import { rememberMediaScrollPosition } from './useMediaScrollRestoration';
import { getDetailNavigationVersion } from './detail-navigation-status';
import { isGeneratedDrivePoster } from './media-poster-delivery';
import useGridPosterRequest, {
  GRID_POSTER_PRELOAD_AHEAD_PX, GRID_POSTER_RELEASE_BEHIND_PX,
} from './useGridPosterRequest';

const HOVER_PREFETCH_DELAY_MS = 120;
const VISIBLE_POSTER_TIMEOUT_MS = 15_000;
const POSTER_RECOVERY_DELAYS_MS = [5_000, 15_000];

const getGridMediaObservationTarget = (link: HTMLElement) =>
  // The link is inside content-visibility containment. The outer tile still
  // has layout before the browser starts rendering its children.
  link.closest<HTMLElement>('[data-media-smart-preview-card]')?.parentElement ?? link;

type VideoCardOptions = {
  enableVideoPreview?: boolean
  preloadVideoPreview?: boolean
  preloadVideoAfterPoster?: boolean
  previewPreloadAheadPx?: number
  autoPreviewEnabled?: boolean
  smartPreviewSelected?: boolean
  mountPreviewOnlyWhenVisible?: boolean
  previewGroupId?: string
  sequencePreviewStartup?: boolean
  previewStartupPriority?: boolean
};

function VideoCard({
  photo, cardRef, eager, fetchPriority, hovered, visible, canRequestPoster, onPosterSettled,
  imageSizes,
  enableVideoPreview = true,
  preloadVideoPreview = false,
  preloadVideoAfterPoster = false,
  previewPreloadAheadPx,
  autoPreviewEnabled = true,
  smartPreviewSelected = false,
  mountPreviewOnlyWhenVisible = false,
  previewGroupId,
  sequencePreviewStartup = false,
  previewStartupPriority = false,
}: VideoCardOptions & {
  photo: Media
  cardRef: RefObject<HTMLAnchorElement | null>
  eager: boolean
  fetchPriority: 'high' | 'auto' | 'low'
  hovered: boolean
  visible: boolean
  canRequestPoster: boolean
  onPosterSettled: () => void
  imageSizes?: string
}) {
  const posterImage = useRef<HTMLImageElement>(null);
  const stopPosterRecovery = useRef<(() => void) | undefined>(undefined);
  const failedPosterImage = useRef<HTMLImageElement | null>(null);
  const [posterRecovery, setPosterRecovery] = useState<{
    source: string
    attempt: 'fresh' | 'optimized' | 'failed'
    freshSrc?: string
    retryAfter?: number
    delayedRetries?: number
  }>();
  const posterSrc = getMediaPosterUrl(photo);
  const [loadedPosterSource, setLoadedPosterSource] = useState<string>();
  const recovery = posterRecovery?.source === posterSrc ? posterRecovery : undefined;
  const generatedDrivePoster = isGeneratedDrivePoster(posterSrc);
  const preferDirectPoster = generatedDrivePoster && (!recovery || recovery.attempt === 'fresh');
  const activePosterSrc = recovery?.freshSrc ?? posterSrc;
  const posterKey = generatedDrivePoster && recovery
    ? recovery.attempt === 'fresh' ? 'fresh' : 'optimized'
    : 'original';
  const retryPoster = useCallback(() => {
    if (!posterSrc || recovery?.attempt === 'failed') { return; }
    if (generatedDrivePoster && !recovery) {
      const url = new URL(posterSrc);
      if (!url.search) {
        url.searchParams.set('posterRetry', String(Date.now()));
        setPosterRecovery({ source: posterSrc, attempt: 'fresh', freshSrc: url.toString() });
        return;
      }
    }
    const delayedRetries = recovery?.delayedRetries ?? 0;
    if (preferDirectPoster && delayedRetries === 0) {
      setPosterRecovery({ source: posterSrc, attempt: 'optimized' });
    } else {
      setPosterRecovery({ source: posterSrc, attempt: 'failed',
        retryAfter: Date.now() + (POSTER_RECOVERY_DELAYS_MS[delayedRetries] ?? 0),
        delayedRetries });
    }
  }, [generatedDrivePoster, posterSrc, preferDirectPoster, recovery]);
  useEffect(() => {
    if (!visible || !generatedDrivePoster || !posterSrc) { return; }
    const delayedRetries = recovery?.delayedRetries ?? 0;
    const waitingToRetry = recovery?.attempt === 'failed';
    if (waitingToRetry && delayedRetries >= POSTER_RECOVERY_DELAYS_MS.length) { return; }
    if (!waitingToRetry && isImageLoaded(posterImage.current)) { return; }
    // Resume a stalled request or a cooldown after returning to the tab. Do
    // not consume the retry budget while hidden or disconnected.
    const retryAfter = recovery?.retryAfter ?? Date.now() + VISIBLE_POSTER_TIMEOUT_MS;
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      if (document.hidden || !navigator.onLine) { return; }
      if (!waitingToRetry && posterImage.current) {
        const image = posterImage.current;
        if (isImageLoaded(image)) { return; }
        // An eager poster can fail before hydration installs its error handler.
        if (failedPosterImage.current === image || (image.complete && image.currentSrc)) {
          retryPoster();
          return;
        }
      }
      timer = window.setTimeout(() => {
        if (document.hidden || !navigator.onLine || isImageLoaded(posterImage.current)) { return; }
        if (!waitingToRetry) {
          retryPoster();
          return;
        }
        const url = new URL(posterSrc);
        url.searchParams.set('posterRetry', String(Date.now()));
        setPosterRecovery({ source: posterSrc, attempt: 'fresh', freshSrc: url.toString(),
          delayedRetries: delayedRetries + 1 });
      }, Math.max(0, retryAfter - Date.now()));
    };
    const stop = () => {
      if (stopPosterRecovery.current !== stop) { return; }
      stopPosterRecovery.current = undefined;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', schedule);
      window.removeEventListener('online', schedule);
    };
    stopPosterRecovery.current = stop;
    document.addEventListener('visibilitychange', schedule);
    window.addEventListener('online', schedule);
    schedule();
    return stop;
  }, [generatedDrivePoster, posterSrc, recovery, retryPoster, visible]);
  const onPosterLoad = useCallback(() => {
    stopPosterRecovery.current?.();
    if (preloadVideoAfterPoster) { setLoadedPosterSource(posterSrc); }
    onPosterSettled();
  }, [onPosterSettled, posterSrc, preloadVideoAfterPoster, setLoadedPosterSource]);
  const previewSrc = getMediaPreviewUrl(photo);
  const wantsVideoPreview = autoPreviewEnabled || hovered;
  const previewSource = usePreviewSourceRecovery(previewSrc, enableVideoPreview && wantsVideoPreview);
  const { src: playbackPreviewSrc, failed: hasVideoFailed } = previewSource;
  const shouldRequestPreview = enableVideoPreview && wantsVideoPreview &&
    Boolean(previewSrc) && !hasVideoFailed;
  const showSelectionFeedback = smartPreviewSelected && shouldRequestPreview;
  const {
    shouldMount, shouldPlay, isActive, isExiting, markPrepared,
  } = useVideoPreviewLifecycle({
    ref: cardRef,
    getObservationTarget: getGridMediaObservationTarget,
    enabled: shouldRequestPreview,
    // The related strip can keep its short warm-up window once the poster
    // is ready. Visible and explicitly selected playback use their own path.
    preloadEnabled: Boolean(enableVideoPreview && preloadVideoPreview &&
      (!preloadVideoAfterPoster || !posterSrc || loadedPosterSource === posterSrc) &&
      !mountPreviewOnlyWhenVisible && previewSrc && !hasVideoFailed),
    preloadAheadPx: previewPreloadAheadPx,
    mountOnlyWhenVisible: mountPreviewOnlyWhenVisible,
    activeGroupId: previewGroupId,
    sequenceStartup: sequencePreviewStartup,
    startupPriority: previewStartupPriority,
    preloadUrl: playbackPreviewSrc,
  });
  const aspectRatio = getMediaAspectRatio(photo);
  const showPosterPlaceholderOnly = !canRequestPoster || recovery?.attempt === 'failed';

  return <div className="relative w-full h-full overflow-hidden bg-dim" style={{ aspectRatio }}>
    {activePosterSrc && (!showPosterPlaceholderOnly || photo.blurData)
      ? <ImageMedium
        key={`${posterKey}:${activePosterSrc}`}
        ref={posterImage}
        src={activePosterSrc}
        sizes={imageSizes}
        unoptimized={preferDirectPoster}
        placeholderOnly={showPosterPlaceholderOnly}
        fallbackToUnoptimized={!generatedDrivePoster}
        recoverVisibleImage={visible}
        revealBeforeHydration
        aspectRatio={aspectRatio}
        alt={altTextForMedia(photo)}
        blurDataURL={photo.blurData}
        className="absolute inset-0 w-full h-full"
        classNameImage="w-full h-full object-cover"
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={fetchPriority}
        onImageReady={onPosterLoad}
        onError={event => {
          onPosterSettled();
          failedPosterImage.current = event.currentTarget;
          // An offscreen error should not immediately start another download.
          if ((visible && !document.hidden && navigator.onLine) || !generatedDrivePoster) {
            retryPoster();
          }
        }}
        showLoadingIndicator
      />
      : <div className="absolute inset-0 bg-dim" />}
    {(shouldMount || isExiting) && playbackPreviewSrc && !hasVideoFailed &&
      <InlineVideoPreview
        src={playbackPreviewSrc}
        active={isActive}
        play={shouldPlay}
        priority={previewStartupPriority}
        sequenceStartup={sequencePreviewStartup}
        onPrepared={markPrepared}
        onError={previewSource.onFatalError}
        onPlaying={previewSource.onPlaying}
      />}
    <div
      data-media-preview-selected={showSelectionFeedback || undefined}
      className={clsx(
        'absolute inset-0 pointer-events-none',
        'transition-opacity duration-200',
        (showSelectionFeedback || isActive || isExiting) && !hasVideoFailed
          ? 'opacity-0 group-hover:opacity-20'
          : 'opacity-100',
        'bg-gradient-to-b from-black/30 via-black/10 to-black/40',
      )}
    />
  </div>;
}

function MediaMedium({
  photo,
  imageSizes,
  sortBy,
  shuffleSeed,
  query,
  selected,
  priority,
  prioritizePoster = false,
  prefetch,
  className,
  onVisible,
  onNavigateStart,
  debugColor,
  enableVideoPreview,
  initiallyLoadPreviewImage = false,
  deferOffscreenMedia = false,
  observeMediaPreload = true,
  pacePosterRequests = false,
  preloadVideoPreview,
  preloadVideoAfterPoster,
  previewPreloadAheadPx,
  autoPreviewEnabled,
  smartPreviewSelected,
  mountPreviewOnlyWhenVisible,
  previewGroupId,
  sequencePreviewStartup,
  previewStartupPriority,
  hoverPreviewEnabled = false,
  ...categories
}: {
  photo: Media
  imageSizes?: string
  sortBy?: import('./sort').SortBy
  shuffleSeed?: string
  query?: string
  selected?: boolean
  priority?: boolean
  prioritizePoster?: boolean
  prefetch?: boolean | null
  className?: string
  onVisible?: () => void
  onNavigateStart?: () => void
  debugColor?: boolean
  initiallyLoadPreviewImage?: boolean
  deferOffscreenMedia?: boolean
  observeMediaPreload?: boolean
  pacePosterRequests?: boolean
  hoverPreviewEnabled?: boolean
} & VideoCardOptions & MediaSetCategory) {
  const ref = useRef<HTMLAnchorElement>(null);
  const router = useRouter();
  const href = pathForMedia({ photo, sortBy, shuffleSeed, query, ...categories });
  const hoverPrefetchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(hoverPrefetchTimer.current), [href]);
  const [isHovered, setIsHovered] = useState(false);
  const [hasNavigationIntent, setHasNavigationIntent] = useState(false);
  const { shouldLoad: shouldLoadMediaImage, isInRange, isVisible } = useMediaPreload({
    ref,
    enabled: observeMediaPreload,
    // A large eager request window can leave dozens of posters queued after
    // a fast jump. The deep grid keeps roughly one to two screens ahead.
    preloadAheadPx: deferOffscreenMedia ? GRID_POSTER_PRELOAD_AHEAD_PX : 2400,
    releaseBehindPx: deferOffscreenMedia ? GRID_POSTER_RELEASE_BEHIND_PX : 800,
    deferInitialMeasurement: true,
    trackViewport: true,
    measureInitialViewport: deferOffscreenMedia,
    getObservationTarget: getGridMediaObservationTarget,
  });
  // Deep grid cards retain their sized link and scroll anchor. Only nearby
  // cards and a small recently seen set hold image and video elements.
  const shouldRenderMedia = !deferOffscreenMedia || shouldLoadMediaImage || isVisible ||
    smartPreviewSelected || isHovered;
  // The grid limits which batches have observers. Start nearby posters here
  // rather than asking the browser to defer them again after they mount.
  const eagerPreviewImage = Boolean(priority) || initiallyLoadPreviewImage ||
    shouldLoadMediaImage || isVisible || Boolean(smartPreviewSelected) || isHovered;
  // Keep preparing upcoming rows, but let the browser service the visible
  // cards first when a scroll jump or Back exposes a new set of posters.
  const requestedPriority = priority || (prioritizePoster && !deferOffscreenMedia) ||
    isVisible || previewStartupPriority
    ? 'high'
    : initiallyLoadPreviewImage ? 'auto' : 'low';
  const isVideo = isVideoMedia(photo);
  // Share one speculative request budget across all poster delivery paths.
  // A visible card bypasses the queue even while earlier rows are loading.
  const { canRequestPoster, prioritizePoster: visibleInQueue, onPosterSettled } = useGridPosterRequest({
    source: isVideo ? getMediaPosterUrl(photo) : photo.url,
    tileRef: ref,
    limited: (pacePosterRequests || deferOffscreenMedia) && !initiallyLoadPreviewImage,
    nearby: isInRange,
    immediate: requestedPriority === 'high' || smartPreviewSelected || isHovered,
  });
  const fetchPriority = visibleInQueue ? 'high' : requestedPriority;

  useVisibility({
    ref,
    onVisible,
  });

  return (
    <LinkWithStatus
      ref={ref}
      href={href}
      data-media-id={photo.id}
      aria-label={!shouldRenderMedia ? altTextForMedia(photo) : undefined}
      className={clsx(
        'group',
        !shouldRenderMedia && 'relative bg-dim',
        'active:brightness-75',
        selected && 'brightness-50',
        className,
      )}
      prefetch={prefetch}
      scroll={false}
      flickerThreshold={0}
      trackLoadingStatus={shouldRenderMedia || hasNavigationIntent}
      onNavigate={() => {
        clearTimeout(hoverPrefetchTimer.current);
        onNavigateStart?.();
        setHasNavigationIntent(true);
        rememberMediaScrollPosition(photo.id, ref.current ?? undefined);
      }}
      onPointerEnter={event => {
        if (event.pointerType === 'mouse') {
          if (hoverPreviewEnabled) { setIsHovered(true); }
          // A scroll can move many cards under a stationary pointer. Reserve
          // speculative route requests for cards the pointer pauses over.
          clearTimeout(hoverPrefetchTimer.current);
          const navigationVersion = getDetailNavigationVersion();
          hoverPrefetchTimer.current = setTimeout(() => {
            // A detail route can remain mounted while the next one loads.
            // Skip outdated hover intent once a real navigation starts.
            if (navigationVersion === getDetailNavigationVersion()) { router.prefetch(href); }
          }, HOVER_PREFETCH_DELAY_MS);
        }
      }}
      onPointerDown={() => {
        if (!shouldRenderMedia) { setHasNavigationIntent(true); }
      }}
      onFocus={event => {
        if (event.currentTarget.matches(':focus-visible')) {
          if (!shouldRenderMedia) { setHasNavigationIntent(true); }
          router.prefetch(href);
        }
      }}
      onPointerLeave={() => {
        clearTimeout(hoverPrefetchTimer.current);
        if (isHovered) { setIsHovered(false); }
      }}
    >
      {({ isLoading }) => (shouldRenderMedia || isLoading) &&
        <div className="relative w-full h-full">
          {isLoading &&
            <div className={clsx(
              'absolute inset-0 flex items-center justify-center',
              'text-white',
              'animate-fade-in',
              'z-10',
              'pointer-events-none',
            )}>
              <Spinner size={20} color="text" />
            </div>}
          {debugColor && photo.colorData &&
            <div className={clsx(
              'absolute inset-2 z-10',
              'opacity-0 group-hover:opacity-100 transition-opacity',
            )}>
              <MediaColors
                className="justify-end"
                colorData={photo.colorData}
              />
            </div>}
          {shouldRenderMedia && (isVideo
            ? <VideoCard
              photo={photo}
              imageSizes={imageSizes}
              cardRef={ref}
              eager={eagerPreviewImage}
              fetchPriority={fetchPriority}
              hovered={hoverPreviewEnabled && isHovered}
              visible={Boolean(isVisible)}
              canRequestPoster={canRequestPoster}
              onPosterSettled={onPosterSettled}
              {...{
                enableVideoPreview, autoPreviewEnabled,
                preloadVideoPreview: preloadVideoPreview && (!deferOffscreenMedia || isInRange),
                preloadVideoAfterPoster,
                previewPreloadAheadPx,
                smartPreviewSelected, mountPreviewOnlyWhenVisible, previewGroupId,
                sequencePreviewStartup, previewStartupPriority,
              }}
            />
            : <ImageMedium
                key={photo.url}
                src={photo.url}
                sizes={imageSizes}
                aspectRatio={photo.aspectRatio}
                blurDataURL={photo.blurData}
                blurCompatibilityMode={doesMediaNeedBlurCompatibility(photo)}
                revealBeforeHydration
                placeholderOnly={!canRequestPoster}
                recoverVisibleImage={isVisible}
                className="flex object-cover w-full h-full"
                classNameImage="object-cover w-full h-full"
                alt={altTextForMedia(photo)}
                priority={priority}
                loading={eagerPreviewImage ? 'eager' : 'lazy'}
                fetchPriority={fetchPriority}
                onImageReady={onPosterSettled}
                onError={onPosterSettled}
                showLoadingIndicator
              />)}
        </div>}
    </LinkWithStatus>
  );
}

// Infinite feeds append pages frequently. Media records and their scalar
// display options stay stable between those appends, so avoid rerunning every
// card's image/video lifecycle hooks whenever the parent grid grows.
export default memo(MediaMedium);

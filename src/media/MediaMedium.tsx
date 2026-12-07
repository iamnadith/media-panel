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
import { subscribeToImageRecovery } from '@/components/image/image-recovery-events';
import { queueVisibleImageProbe } from '@/components/image/visible-image-probe';
import { clsx } from 'clsx/lite';
import { pathForMedia } from '@/app/path';
import { memo, useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import useVisibility from '@/utility/useVisibility';
import LinkWithStatus from '@/components/LinkWithStatus';
import Spinner from '@/components/Spinner';
import MediaColors from './color/MediaColors';
import useVideoPreviewLifecycle from './video-preview-lifecycle';
import useMediaPreload from './useMediaPreload';
import InlineVideoPreview from './InlineVideoPreview';
import { rememberMediaScrollPosition } from './useMediaScrollRestoration';
import useMediaRoutePrefetch from './useMediaRoutePrefetch';
import { isGeneratedDrivePoster } from './media-poster-delivery';
import { forgetGridPoster, getRecentGridPoster, rememberGridPoster, wasGridPosterRecentlyLoaded } from './recent-grid-posters';
import useGridPosterRequest, {
  GRID_POSTER_PRELOAD_AHEAD_PX, GRID_POSTER_RELEASE_BEHIND_PX,
} from './useGridPosterRequest';

const VISIBLE_POSTER_TIMEOUT_MS = 15_000;
const VISIBLE_POSTER_PROBE_MS = 4_000;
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
  photo, cardRef, eager, fetchPriority, hovered, visible, canRequestPoster, onPosterSettled, onPosterError,
  imageSizes,
  pausePosterProbe = false,
  pausePosterRecovery = false,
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
  onPosterError: () => void
  imageSizes?: string
  pausePosterProbe?: boolean
  pausePosterRecovery?: boolean
}) {
  const posterImage = useRef<HTMLImageElement>(null);
  const stopPosterRecovery = useRef<(() => void) | undefined>(undefined);
  const failedPosterImage = useRef<HTMLImageElement | null>(null);
  const posterSrc = getMediaPosterUrl(photo);
  const generatedDrivePoster = isGeneratedDrivePoster(posterSrc);
  const [posterRecovery, setPosterRecovery] = useState<{
    source: string
    attempt: 'original' | 'reused' | 'fresh' | 'optimized' | 'failed'
    freshSrc?: string
    retryAfter?: number
    delayedRetries?: number
  } | undefined>(() => {
    if (!generatedDrivePoster || !posterSrc) { return; }
    const freshSrc = getRecentGridPoster(posterSrc);
    if (freshSrc && freshSrc !== posterSrc) { return { source: posterSrc, attempt: 'reused', freshSrc }; }
  });
  const [loadedPosterSource, setLoadedPosterSource] = useState<string>();
  const recovery = posterRecovery?.source === posterSrc ? posterRecovery : undefined;
  const preferDirectPoster = generatedDrivePoster && recovery?.attempt !== 'optimized' && recovery?.attempt !== 'failed';
  const activePosterSrc = recovery?.freshSrc ?? posterSrc;
  const posterKey = generatedDrivePoster ? recovery?.attempt ?? 'original' : 'original';
  const stableDrivePoster = generatedDrivePoster && (!recovery || recovery.attempt === 'original')
    ? posterSrc : undefined;
  const retryPoster = useCallback(() => {
    if (!posterSrc || recovery?.attempt === 'failed') { return; }
    if (recovery?.attempt === 'reused') {
      setPosterRecovery({ source: posterSrc, attempt: 'original' });
      return;
    }
    if (stableDrivePoster) {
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
      // A poster in cooldown has no live transfer. Release its viewport
      // slot here even if the last attempt stalled without an error event.
      onPosterError();
      setPosterRecovery({ source: posterSrc, attempt: 'failed',
        retryAfter: Date.now() + (POSTER_RECOVERY_DELAYS_MS[delayedRetries] ?? 0),
        delayedRetries });
    }
  }, [onPosterError, posterSrc, preferDirectPoster, recovery, stableDrivePoster]);
  useEffect(() => {
    // Keep the displayed poster while navigation is pending. Its retries
    // can resume if the current route stays mounted after a failed navigation.
    if (!visible || !generatedDrivePoster || !posterSrc || pausePosterRecovery) { return; }
    const delayedRetries = recovery?.delayedRetries ?? 0;
    const waitingToRetry = recovery?.attempt === 'failed';
    if (waitingToRetry && delayedRetries >= POSTER_RECOVERY_DELAYS_MS.length) { return; }
    if (!waitingToRetry && isImageLoaded(posterImage.current)) { return; }
    // Resume a stalled request or a cooldown after returning to the tab. Do
    // not consume the retry budget while hidden or disconnected.
    const retryAfter = recovery?.retryAfter ?? Date.now() + VISIBLE_POSTER_TIMEOUT_MS;
    let timer: number | undefined;
    let probeTimer: number | undefined;
    let cancelProbe: (() => void) | undefined;
    const clearPending = () => {
      window.clearTimeout(timer);
      window.clearTimeout(probeTimer);
      cancelProbe?.();
      cancelProbe = undefined;
    };
    const schedule = () => {
      clearPending();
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
      const image = posterImage.current;
      if (!stableDrivePoster || !image || !canRequestPoster || pausePosterProbe) { return; }
      const canProbe = () => !document.hidden && navigator.onLine && image.isConnected &&
        posterImage.current === image && !isImageLoaded(image);
      probeTimer = window.setTimeout(() => {
        const url = new URL(stableDrivePoster);
        if (url.search) { return; }
        url.searchParams.set('posterRetry', String(Date.now()));
        const freshSrc = url.toString();
        cancelProbe = queueVisibleImageProbe(freshSrc, canProbe, loadedSrc => {
          setPosterRecovery({ source: stableDrivePoster, attempt: 'fresh', freshSrc: loadedSrc });
        }, { key: `drive-retry:${stableDrivePoster}` });
      }, VISIBLE_POSTER_PROBE_MS);
    };
    const unsubscribe = subscribeToImageRecovery(event => {
      if (event === 'offline') { clearPending(); }
      else { schedule(); }
    });
    const stop = () => {
      if (stopPosterRecovery.current !== stop) { return; }
      stopPosterRecovery.current = undefined;
      clearPending();
      unsubscribe();
    };
    stopPosterRecovery.current = stop;
    schedule();
    return stop;
  }, [canRequestPoster, generatedDrivePoster, pausePosterProbe, pausePosterRecovery, posterSrc, recovery,
    retryPoster, stableDrivePoster, visible]);
  const onPosterLoad = useCallback(() => {
    stopPosterRecovery.current?.();
    if (posterSrc && (stableDrivePoster || recovery?.attempt === 'fresh')) {
      rememberGridPoster(posterSrc, activePosterSrc);
    }
    if (preloadVideoAfterPoster) { setLoadedPosterSource(posterSrc); }
    onPosterSettled();
  }, [activePosterSrc, onPosterSettled, posterSrc, preloadVideoAfterPoster, recovery?.attempt, stableDrivePoster]);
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
        cancelOnUnmount
        fallbackToUnoptimized={!generatedDrivePoster}
        recoverVisibleImage={visible && !pausePosterRecovery}
        onImageUnavailable={generatedDrivePoster ? undefined : onPosterError}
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
          if (generatedDrivePoster && posterSrc) { forgetGridPoster(posterSrc, activePosterSrc); }
          failedPosterImage.current = event.currentTarget;
          if (generatedDrivePoster && visible && !pausePosterRecovery &&
              !document.hidden && navigator.onLine) {
            // Keep priority across immediate retries so speculative work
            // can't jump ahead of a poster the user is still looking at.
            retryPoster();
          } else {
            onPosterError();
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
  nativeLazyPosters = false,
  pausePosterProbe = false,
  pauseBackgroundPosters = false,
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
  nativeLazyPosters?: boolean
  pausePosterProbe?: boolean
  pauseBackgroundPosters?: boolean
  hoverPreviewEnabled?: boolean
} & VideoCardOptions & MediaSetCategory) {
  const ref = useRef<HTMLAnchorElement>(null);
  const href = pathForMedia({ photo, sortBy, shuffleSeed, query, ...categories });
  const intentPrefetch = useMediaRoutePrefetch(href);
  const [isHovered, setIsHovered] = useState(false);
  const [hasNavigationIntent, setHasNavigationIntent] = useState(false);
  const limitPosterRequests = pacePosterRequests || deferOffscreenMedia;
  const { shouldLoad: shouldLoadMediaImage, isInRange, isVisible } = useMediaPreload({
    ref,
    enabled: observeMediaPreload,
    // A large eager request window can leave dozens of posters queued after
    // a fast jump. The deep grid keeps roughly one to two screens ahead.
    preloadAheadPx: deferOffscreenMedia ? GRID_POSTER_PRELOAD_AHEAD_PX : 2400,
    releaseBehindPx: deferOffscreenMedia ? GRID_POSTER_RELEASE_BEHIND_PX : 800,
    deferInitialMeasurement: true,
    // Related posters are already in the HTML with native lazy loading.
    // Only their viewport priority needs a client-side update.
    trackPreloadRange: !nativeLazyPosters || limitPosterRequests,
    trackViewport: true,
    measureInitialViewport: deferOffscreenMedia,
    getObservationTarget: getGridMediaObservationTarget,
  });
  // React turns server-rendered eager images into document preloads. Keep
  // these initial Grid images element-owned so a scroll can cancel them.
  const useNativeInitialPoster = limitPosterRequests && initiallyLoadPreviewImage;
  // The grid limits which batches have observers. Start nearby posters here
  // rather than asking the browser to defer them again after they mount.
  const eagerPreviewImage = Boolean(priority || smartPreviewSelected || isHovered ||
    (!useNativeInitialPoster && (initiallyLoadPreviewImage || isVisible ||
      (!nativeLazyPosters && shouldLoadMediaImage))));
  // Keep preparing upcoming rows, but let the browser service the visible
  // cards first when a scroll jump or Back exposes a new set of posters.
  const requestedPriority = priority || (prioritizePoster && !deferOffscreenMedia) ||
    (isVisible && !limitPosterRequests) || previewStartupPriority
    ? 'high'
    : initiallyLoadPreviewImage ? 'auto' : 'low';
  const isVideo = isVideoMedia(photo);
  const posterSource = isVideo ? getMediaPosterUrl(photo) : photo.url;
  const isWarmPoster = Boolean(!pauseBackgroundPosters && isVideo && isInRange && posterSource &&
    wasGridPosterRecentlyLoaded(posterSource));
  const shouldLoadPosterImmediately = Boolean(priority || previewStartupPriority ||
    smartPreviewSelected || isHovered);
  // A warm hint can miss the browser cache. Keep native lazy loading for
  // these offscreen images so they do not compete with visible downloads.
  const { canRequestPoster, prioritizePoster: visibleInQueue, onPosterSettled, onPosterError } = useGridPosterRequest({
    source: posterSource,
    tileRef: ref,
    limited: limitPosterRequests,
    nearby: isInRange,
    immediate: shouldLoadPosterImmediately,
    visible: isVisible,
    initiallyRequested: initiallyLoadPreviewImage,
    warm: isWarmPoster,
    pauseBackground: pauseBackgroundPosters,
  });
  // A viewport promotion can precede the observer's state update after a
  // fling. Mount the image in the same render as its high-priority request.
  const shouldRenderMedia = !deferOffscreenMedia || shouldLoadMediaImage ||
    isVisible || visibleInQueue || smartPreviewSelected || isHovered;
  const eagerVideoPoster = visibleInQueue || (eagerPreviewImage &&
    (!isWarmPoster || initiallyLoadPreviewImage || isVisible || shouldLoadPosterImmediately));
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
        intentPrefetch.cancel();
        onNavigateStart?.();
        setHasNavigationIntent(true);
        rememberMediaScrollPosition(photo.id, ref.current ?? undefined);
      }}
      onPointerEnter={event => {
        if (event.pointerType === 'mouse') {
          if (hoverPreviewEnabled) { setIsHovered(true); }
          intentPrefetch.onHover(event.currentTarget);
        }
      }}
      onPointerDown={() => {
        if (!shouldRenderMedia) { setHasNavigationIntent(true); }
      }}
      onFocus={event => {
        if (event.currentTarget.matches(':focus-visible')) {
          if (!shouldRenderMedia) { setHasNavigationIntent(true); }
          intentPrefetch.onFocusVisible();
        }
      }}
      onPointerLeave={() => {
        intentPrefetch.cancel();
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
              eager={eagerVideoPoster}
              fetchPriority={fetchPriority}
              hovered={hoverPreviewEnabled && isHovered}
              visible={Boolean(isVisible || visibleInQueue)}
              canRequestPoster={canRequestPoster}
              onPosterSettled={onPosterSettled}
              onPosterError={onPosterError}
              pausePosterProbe={pausePosterProbe}
              pausePosterRecovery={pauseBackgroundPosters}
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
                cancelOnUnmount
                recoverVisibleImage={(isVisible || visibleInQueue) && !pauseBackgroundPosters}
                onImageUnavailable={onPosterError}
                className="flex object-cover w-full h-full"
                classNameImage="object-cover w-full h-full"
                alt={altTextForMedia(photo)}
                priority={priority}
                loading={visibleInQueue || eagerPreviewImage ? 'eager' : 'lazy'}
                fetchPriority={fetchPriority}
                onImageReady={onPosterSettled}
                onError={onPosterError}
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

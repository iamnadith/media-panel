'use client';

/* eslint-disable jsx-a11y/alt-text */
import { BLUR_ENABLED } from '@/app/config';
import { useAppState } from '@/app/AppState';
import { clsx}  from 'clsx/lite';
import Image, { ImageProps } from 'next/image';
import {
  RefObject,
  SyntheticEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import Spinner from '../Spinner';
import { isImageLoaded } from './image-loading';

// Briefly remember failed transforms across card remounts. Retry the optimizer
// after a cooldown so a transient failure does not pin a card to storage.
// This is intentionally per source: cached transformed images can still load
// even after a different, uncached transformation has exceeded Vercel quota.
const MAX_REMEMBERED_DIRECT_FALLBACK_SOURCES = 512;
const directFallbackSources = new Map<string, number>();
const OPTIMIZER_COOLDOWN_MS = 30_000;
let optimizerUnavailableUntil = 0;
let lastConfirmedOptimizerFailure: { source: string; at: number } | undefined;
const IMAGE_OPTIMIZER_UNAVAILABLE_SESSION_KEY =
  'media-panel:image-optimizer-unavailable';

// A public grid can contain hundreds of images. One ResizeObserver and one
// pageshow listener per card created a resume storm on mobile browsers. Share
// one observer and batch changed images into a single animation frame.
const imageStateSyncCallbacks = new Map<HTMLImageElement, () => void>();
const pendingImageStateSyncs = new Set<HTMLImageElement>();
let sharedImageResizeObserver: ResizeObserver | undefined;
let imageStateSyncFrame: number | undefined;

const flushPendingImageStateSyncs = () => {
  imageStateSyncFrame = undefined;
  const images = [...pendingImageStateSyncs];
  pendingImageStateSyncs.clear();
  images.forEach(image => imageStateSyncCallbacks.get(image)?.());
};

const getSharedImageResizeObserver = () => {
  if (typeof ResizeObserver === 'undefined') { return undefined; }
  sharedImageResizeObserver ??= new ResizeObserver(entries => {
    entries.forEach(entry => {
      if (entry.target instanceof HTMLImageElement) {
        pendingImageStateSyncs.add(entry.target);
      }
    });
    if (imageStateSyncFrame === undefined) {
      imageStateSyncFrame = window.requestAnimationFrame(
        flushPendingImageStateSyncs,
      );
    }
  });
  return sharedImageResizeObserver;
};

const observeImageState = (
  image: HTMLImageElement,
  sync: () => void,
) => {
  imageStateSyncCallbacks.set(image, sync);
  getSharedImageResizeObserver()?.observe(image);
  return () => {
    sharedImageResizeObserver?.unobserve(image);
    imageStateSyncCallbacks.delete(image);
    pendingImageStateSyncs.delete(image);
    if (imageStateSyncCallbacks.size === 0) {
      sharedImageResizeObserver?.disconnect();
      sharedImageResizeObserver = undefined;
      if (imageStateSyncFrame !== undefined) {
        window.cancelAnimationFrame(imageStateSyncFrame);
        imageStateSyncFrame = undefined;
      }
      pendingImageStateSyncs.clear();
    }
  };
};

const recordOptimizerFailure = (source: string) => {
  const now = Date.now();
  if (optimizerUnavailableUntil > now) { return; }
  const previous = lastConfirmedOptimizerFailure;
  lastConfirmedOptimizerFailure = { source, at: now };
  // One bad transform can be specific to a file or requested size.
  if (!previous || previous.source === source ||
    now - previous.at > OPTIMIZER_COOLDOWN_MS) { return; }
  lastConfirmedOptimizerFailure = undefined;
  optimizerUnavailableUntil = now + OPTIMIZER_COOLDOWN_MS;
  try {
    window.sessionStorage.setItem(
      IMAGE_OPTIMIZER_UNAVAILABLE_SESSION_KEY,
      String(optimizerUnavailableUntil),
    );
  } catch { /* storage can be unavailable in privacy mode */ }
};

const wasImageOptimizerUnavailableInSession = () => {
  const now = Date.now();
  if (optimizerUnavailableUntil > now) { return true; }
  try {
    const expiresAt = Number(window.sessionStorage.getItem(
      IMAGE_OPTIMIZER_UNAVAILABLE_SESSION_KEY,
    ));
    if (Number.isFinite(expiresAt) && expiresAt > now) {
      optimizerUnavailableUntil = expiresAt;
      return true;
    }
  } catch { /* storage can be unavailable in privacy mode */ }
  return false;
};

const rememberDirectFallbackSource = (src: string) => {
  directFallbackSources.delete(src);
  directFallbackSources.set(src, Date.now() + OPTIMIZER_COOLDOWN_MS);
  while (directFallbackSources.size > MAX_REMEMBERED_DIRECT_FALLBACK_SOURCES) {
    const oldestSrc = directFallbackSources.values().next().value;
    if (typeof oldestSrc !== 'string') { break; }
    directFallbackSources.delete(oldestSrc);
  }
};

export default function ImageWithFallback({
  ref: refProp,
  className,
  classNameImage = 'object-cover h-full',
  blurDataURL,
  blurCompatibilityLevel = 'low',
  classNameFallback,
  priority,
  unoptimized = false,
  fallbackToUnoptimized = false,
  revealBeforeHydration = false,
  onLoad: onImageLoad,
  onError: onImageError,
  showLoadingIndicator = false,
  placeholderOnly = false,
  ...props
}: ImageProps & {
  ref?: RefObject<HTMLImageElement | null>
  blurCompatibilityLevel?: 'none' | 'low' | 'high'
  classNameImage?: string
  classNameFallback?: string
  fallbackToUnoptimized?: boolean
  revealBeforeHydration?: boolean
  showLoadingIndicator?: boolean
  placeholderOnly?: boolean
}) {
  const ref = useRef<HTMLImageElement>(null);
  const hasLoadedRef = useRef(false);
  const failedTransformSource = useRef<string | undefined>(undefined);

  const { shouldDebugImageFallbacks } = useAppState();

  const [isLoading, setIsLoading] = useState(true);
  const [didError, setDidError] = useState(false);
  const [isDirectFallback, setIsDirectFallback] = useState(() =>
    fallbackToUnoptimized && typeof props.src === 'string' && (
      (directFallbackSources.get(props.src) ?? 0) > Date.now()
    ),
  );
  const directFallbackSrc = fallbackToUnoptimized &&
    typeof props.src === 'string'
    ? props.src
    : undefined;

  const onLoad = useCallback(
    (event: SyntheticEvent<HTMLImageElement, Event>) => {
      hasLoadedRef.current = true;
      setIsLoading(false);
      setDidError(false);
      if (isDirectFallback && directFallbackSrc &&
        failedTransformSource.current === directFallbackSrc) {
        failedTransformSource.current = undefined;
        recordOptimizerFailure(directFallbackSrc);
      }
      onImageLoad?.(event);
    },
    [directFallbackSrc, isDirectFallback, onImageLoad],
  );

  useLayoutEffect(() => {
    if (placeholderOnly || !fallbackToUnoptimized || !directFallbackSrc || isDirectFallback) {
      return;
    }
    let fallbackFrame: number | undefined;
    const getImage = () => refProp?.current ?? ref.current;
    const cancelFallback = () => {
      if (fallbackFrame === undefined) { return; }
      window.cancelAnimationFrame(fallbackFrame);
      fallbackFrame = undefined;
    };
    const scheduleDirectUnlessOptimizedImageIsReady = () => {
      cancelFallback();
      // Give a transformed response already present in the browser HTTP cache
      // one paint opportunity to complete. If it is not ready by then, avoid
      // waiting on a quota-limited optimizer and request storage directly.
      fallbackFrame = window.requestAnimationFrame(() => {
        fallbackFrame = undefined;
        if (hasLoadedRef.current || isImageLoaded(getImage())) { return; }
        hasLoadedRef.current = false;
        setIsLoading(true);
        setDidError(false);
        setIsDirectFallback(true);
      });
    };
    if (wasImageOptimizerUnavailableInSession()) {
      scheduleDirectUnlessOptimizedImageIsReady();
    }
    return () => {
      cancelFallback();
    };
  }, [directFallbackSrc, fallbackToUnoptimized, isDirectFallback, placeholderOnly, refProp]);
  const onError = useCallback(
    (event: SyntheticEvent<HTMLImageElement, Event>) => {
      hasLoadedRef.current = false;
      if (fallbackToUnoptimized && !isDirectFallback) {
        // A transformed image can fail because the optimizer is unavailable or
        // over quota even though the stable storage object is healthy. Retry the
        // same URL directly before showing the permanent image fallback.
        if (directFallbackSrc) {
          rememberDirectFallbackSource(directFallbackSrc);
          failedTransformSource.current = directFallbackSrc;
        }
        setIsDirectFallback(true);
        setIsLoading(true);
        setDidError(false);
        return;
      }
      // A failed direct request gives us no working route to remember.
      if (directFallbackSrc) { directFallbackSources.delete(directFallbackSrc); }
      setDidError(true);
      onImageError?.(event);
    },
    [
      directFallbackSrc,
      fallbackToUnoptimized,
      isDirectFallback,
      onImageError,
    ],
  );

  useEffect(() => {
    const image = refProp?.current ?? ref.current;
    const syncLoadedState = () => {
      if (isImageLoaded(image)) {
        setIsLoading(false);
      }
    };
    if (isImageLoaded(image)) {
      // Eager offscreen images can finish before React attaches onLoad. Sync
      // from the DOM so their fallback cannot remain over a decoded image.
      setIsLoading(false);
    }

    // Grid-mode changes resize already-mounted lazy images. Some mobile
    // compositors decode those images during the geometry change without
    // delivering another React load event, leaving the opaque fallback over
    // a valid bitmap until refresh. Reconcile from the actual image element
    // whenever its rendered box changes.
    return image ? observeImageState(image, syncLoadedState) : undefined;
  }, [placeholderOnly, refProp]);

  const getBlurClass = () => {
    switch (blurCompatibilityLevel) {
      case 'high':
      // Fix poorly blurred placeholder data generated on client
        return 'blur-[4px] @xs:blue-md scale-[1.05]';
      case 'low':
        return 'blur-[2px] @xs:blue-md scale-[1.01]';
    }
  };

  return (
    <div
      className={clsx(
        'flex relative',
        revealBeforeHydration && 'z-0',
        className,
      )}
    >
      {!placeholderOnly && <Image ref={refProp ?? ref} {...{
        ...props,
        priority,
        unoptimized: unoptimized || isDirectFallback,
        // Grid images can finish before hydration. Paint the decoded bitmap
        // over its placeholder immediately instead of waiting for onLoad.
        className: clsx(
          revealBeforeHydration && 'relative z-[1]',
          didError && 'opacity-0',
          classNameImage,
        ),
        onLoad,
        onError,
      }} />}
      <div
        className={clsx(
          '@container',
          'absolute inset-0 pointer-events-none',
          'overflow-hidden',
          revealBeforeHydration && 'z-0',
          !(BLUR_ENABLED && blurDataURL) &&
            (classNameFallback ?? 'bg-main'),
          (placeholderOnly || isLoading || didError || shouldDebugImageFallbacks)
            ? 'opacity-100'
            : 'opacity-0',
        )}
      >
        {(BLUR_ENABLED && blurDataURL)
          ? <img {...{
            ...props,
            src: blurDataURL,
            className: clsx(
              getBlurClass(),
              classNameImage,
            ),
          }} />
          :  <div className={clsx(
            'w-full h-full',
            classNameFallback ?? 'bg-gray-100/50 dark:bg-gray-900/50',
          )} />}
      </div>
      {!placeholderOnly && showLoadingIndicator && isLoading && !didError &&
        !(BLUR_ENABLED && blurDataURL) &&
        <span className={clsx(
          'absolute inset-0 flex items-center justify-center',
          revealBeforeHydration ? 'z-0' : 'z-10',
          'pointer-events-none',
        )}>
          <Spinner size={16} color="semi-transparent" />
        </span>}
    </div>
  );
}

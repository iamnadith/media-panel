'use client';

/* eslint-disable jsx-a11y/alt-text */
import { BLUR_ENABLED } from '@/app/config';
import { clsx}  from 'clsx/lite';
import Image, { ImageProps } from 'next/image';
import {
  RefObject,
  SyntheticEvent,
  useContext,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import Spinner from '../Spinner';
import { ImageFallbackDebugContext } from './ImageFallbackDebugContext';
import { isImageLoaded } from './image-loading';
import { subscribeToImageRecovery } from './image-recovery-events';
import { queueVisibleImageProbe } from './visible-image-probe';

// Briefly remember failed transforms across card remounts. Retry the optimizer
// after a cooldown so a transient failure does not pin a card to storage.
// This is intentionally per source: cached transformed images can still load
// even after a different, uncached transformation has exceeded Vercel quota.
const MAX_REMEMBERED_DIRECT_FALLBACK_SOURCES = 512;
const directFallbackSources = new Map<string, number>();
const OPTIMIZER_COOLDOWN_MS = 30_000;
const VISIBLE_IMAGE_FALLBACK_MS = 4_000;
const FAILED_DIRECT_IMAGE_RETRY_MS = 1_000;
const VISIBLE_IMAGE_PROBE_RETRY_MS = 1_800;
const GRID_IMAGE_STALL_MS = 8_000;
let optimizerUnavailableUntil: number | undefined;
let lastConfirmedOptimizerFailure: { source: string; at: number } | undefined;
const IMAGE_OPTIMIZER_UNAVAILABLE_SESSION_KEY =
  'media-panel:image-optimizer-unavailable';
const isRecoverableImageSource = (source: string) =>
  /^https?:\/\//i.test(source) || /^\/(?!\/)[^\\\s]+$/.test(source);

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
  if ((optimizerUnavailableUntil ?? 0) > now) { return; }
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
  if (optimizerUnavailableUntil === undefined) {
    // The single document-wide value is updated in memory when a new
    // failure is confirmed. Repeated card mounts can reuse that snapshot.
    optimizerUnavailableUntil = 0;
    try {
      const expiresAt = Number(window.sessionStorage.getItem(
        IMAGE_OPTIMIZER_UNAVAILABLE_SESSION_KEY,
      ));
      if (Number.isFinite(expiresAt)) { optimizerUnavailableUntil = expiresAt; }
    } catch { /* storage can be unavailable in privacy mode */ }
  }
  return optimizerUnavailableUntil > Date.now();
};

const rememberDirectFallbackSource = (src: string) => {
  directFallbackSources.delete(src);
  directFallbackSources.set(src, Date.now() + OPTIMIZER_COOLDOWN_MS);
  while (directFallbackSources.size > MAX_REMEMBERED_DIRECT_FALLBACK_SOURCES) {
    const oldestSrc = directFallbackSources.keys().next().value;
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
  unoptimized: unoptimizedFromProps = false,
  fallbackToUnoptimized = false,
  recoverVisibleImage = false,
  observeImageResize = true,
  revealBeforeHydration = false,
  onImageReady,
  onLoad: onImageLoad,
  onError: onImageError,
  showLoadingIndicator = false,
  placeholderOnly = false,
  cancelOnUnmount = false,
  onImageUnavailable,
  ...props
}: ImageProps & {
  ref?: RefObject<HTMLImageElement | null>
  blurCompatibilityLevel?: 'none' | 'low' | 'high'
  classNameImage?: string
  classNameFallback?: string
  fallbackToUnoptimized?: boolean
  recoverVisibleImage?: boolean
  observeImageResize?: boolean
  revealBeforeHydration?: boolean
  showLoadingIndicator?: boolean
  placeholderOnly?: boolean
  cancelOnUnmount?: boolean
  onImageUnavailable?: () => void
  onImageReady?: () => void
}) {
  const ref = useRef<HTMLImageElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const loadedSourceRef = useRef<ImageProps['src']>(undefined);
  const readySource = useRef<ImageProps['src'] | undefined>(undefined);
  const failedTransformSource = useRef<string | undefined>(undefined);
  const retriedStalledSource = useRef<ImageProps['src'] | undefined>(undefined);

  const shouldDebugImageFallbacks = useContext(ImageFallbackDebugContext);

  const [loadedSource, setLoadedSource] = useState<ImageProps['src']>();
  const [failedSource, setFailedSource] = useState<ImageProps['src']>();
  const [stalledSource, setStalledSource] = useState<ImageProps['src']>();
  const [directRetry, setDirectRetry] = useState(0);
  const isLoading = loadedSource !== props.src;
  const didError = failedSource === props.src;
  const didStall = stalledSource === props.src;
  // Next's default local image policy rejects query strings at render time.
  // Keep the browser URL intact without widening the optimizer's allowlist.
  const hasLocalQuery = typeof props.src === 'string' &&
    /^\/(?!\/)[^#?\\]*\?[^#]/.test(props.src);
  const unoptimized = unoptimizedFromProps || hasLocalQuery;
  const [isDirectFallback, setIsDirectFallback] = useState(() =>
    fallbackToUnoptimized && typeof props.src === 'string' && (
      (directFallbackSources.get(props.src) ?? 0) > Date.now()
    ),
  );
  const directFallbackSrc = fallbackToUnoptimized &&
    typeof props.src === 'string'
    ? props.src
    : undefined;

  const markImageReady = useCallback(() => {
    loadedSourceRef.current = props.src;
    setLoadedSource(props.src);
    setFailedSource(undefined);
    if (isDirectFallback && directFallbackSrc &&
      failedTransformSource.current === directFallbackSrc) {
      failedTransformSource.current = undefined;
      recordOptimizerFailure(directFallbackSrc);
    }
    if (onImageReady && readySource.current !== props.src) {
      readySource.current = props.src;
      onImageReady();
    }
  }, [directFallbackSrc, isDirectFallback, onImageReady, props.src,
    setFailedSource, setLoadedSource]);

  const onLoad = useCallback(
    (event: SyntheticEvent<HTMLImageElement, Event>) => {
      // Next can finish decoding an abandoned image after its replacement
      // mounts. A detached element must not settle the new request.
      if (!event.currentTarget.isConnected ||
        event.currentTarget !== (refProp?.current ?? ref.current)) { return; }
      markImageReady();
      onImageLoad?.(event);
    },
    [markImageReady, onImageLoad, refProp],
  );

  useLayoutEffect(() => {
    if (placeholderOnly || !fallbackToUnoptimized || !directFallbackSrc ||
    unoptimized || isDirectFallback) {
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
        if (loadedSourceRef.current === props.src || isImageLoaded(getImage())) { return; }
        loadedSourceRef.current = undefined;
        setLoadedSource(undefined);
        setFailedSource(undefined);
        setIsDirectFallback(true);
      });
    };
    if (wasImageOptimizerUnavailableInSession()) {
      scheduleDirectUnlessOptimizedImageIsReady();
    }
    return () => {
      cancelFallback();
    };
  }, [directFallbackSrc, fallbackToUnoptimized, isDirectFallback, placeholderOnly,
    props.src, refProp, unoptimized]);

  useEffect(() => {
    // The replacement can outlive its original viewport priority. Check its
    // current geometry before retrying or retiring it.
    const wasRetriedInViewport = retriedStalledSource.current === props.src;
    if (!onImageUnavailable || (!recoverVisibleImage && !wasRetriedInViewport) || placeholderOnly ||
      (!isLoading && !wasRetriedInViewport) || didError || didStall || !directFallbackSrc ||
      !isRecoverableImageSource(directFallbackSrc)) { return; }
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      if (document.hidden || !navigator.onLine) { return; }
      timer = window.setTimeout(() => {
        const image = refProp?.current ?? ref.current;
        if (!image?.isConnected || isImageLoaded(image) || document.hidden || !navigator.onLine) { return; }
        const { top, bottom, left, right } = (containerRef.current ?? image).getBoundingClientRect();
        if (bottom <= Math.max(top, 0) || right <= Math.max(left, 0) ||
            top >= window.innerHeight || left >= window.innerWidth) { return; }

        if (!unoptimized && !isDirectFallback) {
          setIsDirectFallback(true);
          return;
        }
        setStalledSource(props.src);
        if (retriedStalledSource.current !== props.src) {
          retriedStalledSource.current = props.src;
        } else {
          loadedSourceRef.current = undefined;
          setLoadedSource(undefined);
          setFailedSource(props.src);
          onImageUnavailable();
        }
      }, GRID_IMAGE_STALL_MS);
    };
    schedule();
    const unsubscribe = subscribeToImageRecovery(schedule);
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [didError, didStall, directFallbackSrc, directRetry, isDirectFallback, isLoading, onImageUnavailable,
    placeholderOnly, props.src, recoverVisibleImage, refProp, unoptimized]);

  useEffect(() => {
    if (!didStall || didError) { return; }
    // Let the abandoned element release its transfer before requesting the
    // same URL again. Signed storage URLs must stay intact.
    const frame = window.requestAnimationFrame(() => {
      loadedSourceRef.current = undefined;
      readySource.current = undefined;
      setLoadedSource(undefined);
      setStalledSource(undefined);
      setDirectRetry(attempt => attempt + 1);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [didError, didStall]);

  useEffect(() => {
    const isDirect = unoptimized || isDirectFallback;
    const wasRetriedInViewport = retriedStalledSource.current === props.src;
    if ((!recoverVisibleImage && !wasRetriedInViewport) || !isLoading || placeholderOnly ||
      (isDirect && !didError) || !directFallbackSrc ||
      !isRecoverableImageSource(directFallbackSrc)) { return; }
    const canRecover = () => !document.hidden && navigator.onLine &&
      loadedSourceRef.current !== props.src && !isImageLoaded(refProp?.current ?? ref.current);
    const isStillVisible = () => {
      if (!canRecover()) { return false; }
      const target = didStall ? containerRef.current : refProp?.current ?? ref.current;
      if (!target?.isConnected) { return false; }
      const { top, bottom, left, right } = target.getBoundingClientRect();
      return right > left && bottom > top && top < window.innerHeight &&
        bottom > 0 && left < window.innerWidth && right > 0;
    };
    let timer: number | undefined;
    let cancelProbe: (() => void) | undefined;
    let retried = false;
    const cancel = () => {
      window.clearTimeout(timer);
      cancelProbe?.();
      cancelProbe = undefined;
    };
    const schedule = (delay: number, retry = false) => {
      cancel();
      if (!canRecover()) { return; }
      timer = window.setTimeout(() => {
        // Keep an unfinished optimized request alive. Only swap it, or retry
        // a failed direct image, when storage has returned a usable response.
        cancelProbe = queueVisibleImageProbe(directFallbackSrc, isStillVisible, () => {
          if (isDirect) {
            setStalledSource(undefined);
            setDirectRetry(attempt => attempt + 1);
          }
          else { setIsDirectFallback(true); }
        }, {
          retry,
          onFailure: () => {
            if (retried) { return; }
            retried = true;
            schedule(VISIBLE_IMAGE_PROBE_RETRY_MS, true);
          },
        });
      }, delay);
    };
    const recoveryDelay = isDirect ? FAILED_DIRECT_IMAGE_RETRY_MS : VISIBLE_IMAGE_FALLBACK_MS;
    schedule(recoveryDelay);
    const unsubscribe = subscribeToImageRecovery(event => {
      if (event === 'offline') { cancel(); }
      else {
        if (event === 'online') { retried = false; }
        schedule(event === 'online' && isDirect ? 0 : recoveryDelay);
      }
    });
    return () => {
      cancel();
      unsubscribe();
    };
  }, [didError, didStall, directFallbackSrc, isDirectFallback, isLoading, placeholderOnly, props.src,
    recoverVisibleImage, refProp, unoptimized]);

  const onError = useCallback(
    (event: SyntheticEvent<HTMLImageElement, Event>) => {
      if (!event.currentTarget.isConnected ||
        event.currentTarget !== (refProp?.current ?? ref.current)) { return; }
      loadedSourceRef.current = undefined;
      setLoadedSource(undefined);
      if (fallbackToUnoptimized && !unoptimized && !isDirectFallback) {
        // A transformed image can fail because the optimizer is unavailable or
        // over quota even though the stable storage object is healthy. Retry the
        // same URL directly before showing the permanent image fallback.
        if (directFallbackSrc) {
          rememberDirectFallbackSource(directFallbackSrc);
          failedTransformSource.current = directFallbackSrc;
        }
        setIsDirectFallback(true);
        setFailedSource(undefined);
        return;
      }
      // A failed direct request gives us no working route to remember.
      if (directFallbackSrc) { directFallbackSources.delete(directFallbackSrc); }
      failedTransformSource.current = undefined;
      setFailedSource(props.src);
      onImageError?.(event);
    },
    [
      directFallbackSrc,
      fallbackToUnoptimized,
      isDirectFallback,
      onImageError,
      props.src,
      refProp,
      setFailedSource,
      setLoadedSource,
      unoptimized,
    ],
  );

  useEffect(() => {
    if (!isLoading || placeholderOnly) { return; }
    const image = refProp?.current ?? ref.current;
    if (!image) { return; }
    const syncLoadedState = () => {
      if (image.isConnected && image === (refProp?.current ?? ref.current) &&
        isImageLoaded(image)) { markImageReady(); }
    };
    if (isImageLoaded(image)) {
      // Eager offscreen images can finish before React attaches onLoad. Sync
      // from the DOM so their fallback cannot remain over a decoded image.
      markImageReady();
      return;
    }

    // Grid-mode changes resize already-mounted lazy images. Some mobile
    // compositors decode those images during the geometry change without
    // delivering another React load event, leaving the opaque fallback over
    // a valid bitmap until refresh. Track size only until the image is ready.
    if (observeImageResize) { return observeImageState(image, syncLoadedState); }
  }, [directRetry, isLoading, markImageReady, observeImageResize, placeholderOnly, refProp]);

  useEffect(() => {
    if (!cancelOnUnmount || placeholderOnly || didStall) { return; }
    const image = refProp?.current ?? ref.current;
    return () => {
      if (!image || image.isConnected || image.complete) { return; }
      // A detached image can keep its network request and occupy a slot.
      // Switch sources after detach so the old request is released.
      image.removeAttribute('srcset');
      image.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    };
  }, [cancelOnUnmount, didStall, directRetry, placeholderOnly, refProp]);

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
      ref={containerRef}
      className={clsx(
        'flex relative',
        revealBeforeHydration && 'z-0',
        className,
      )}
    >
      {!placeholderOnly && !didStall && <Image key={directRetry} ref={refProp ?? ref} {...{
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
      {/* Release the decoded blur and its rendering layer after the real image loads. */}
      {(placeholderOnly || isLoading || didError || shouldDebugImageFallbacks) && <div
        aria-hidden={!placeholderOnly || undefined}
        className={clsx(
          '@container',
          'absolute inset-0 pointer-events-none',
          'overflow-hidden',
          revealBeforeHydration && 'z-0',
          !(BLUR_ENABLED && blurDataURL) &&
            (classNameFallback ?? 'bg-main'),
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
      </div>}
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

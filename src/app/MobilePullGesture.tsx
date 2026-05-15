'use client';

import { useAppState } from '@/app/AppState';
import IconSearch from '@/components/icons/IconSearch';
import { clsx } from 'clsx/lite';
import { IoRefresh } from 'react-icons/io5';
import { useEffect, useRef, useState } from 'react';

const SEARCH_PULL_THRESHOLD_PX = 96;
const REFRESH_PULL_THRESHOLD_PX = 330;
const MAX_PULL_START_SCROLL_Y = 12;
const MAX_PULL_VISUAL_PX = 340;
const VISUAL_PULL_DAMPING = 0.82;

const triggerHaptic = (duration = 10) => {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    navigator.vibrate([duration]);
  }
};

const isInteractiveElement = (target: EventTarget | null) =>
  target instanceof Element && Boolean(target.closest([
    'input',
    'textarea',
    'select',
    'button',
    'a',
    '[role="button"]',
    '[data-radix-popper-content-wrapper]',
    '[cmdk-root]',
  ].join(', ')));

export default function MobilePullGesture() {
  const { isCommandKOpen, setIsCommandKOpen } = useAppState();
  const startYRef = useRef<number | undefined>(undefined);
  const currentDeltaYRef = useRef(0);
  const shouldHandleRef = useRef(false);
  const didTriggerSearchHapticRef = useRef(false);
  const didTriggerRefreshHapticRef = useRef(false);
  const [pullDistance, setPullDistance] = useState(0);

  useEffect(() => {
    const htmlStyle = document.documentElement.style;
    const bodyStyle = document.body.style;
    const previousHtmlOverscroll = htmlStyle.overscrollBehaviorY;
    const previousBodyOverscroll = bodyStyle.overscrollBehaviorY;
    htmlStyle.overscrollBehaviorY = 'none';
    bodyStyle.overscrollBehaviorY = 'none';

    const onTouchStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch) { return; }
      shouldHandleRef.current =
        window.scrollY <= MAX_PULL_START_SCROLL_Y &&
        !isCommandKOpen &&
        !isInteractiveElement(event.target);
      startYRef.current = shouldHandleRef.current ? touch.clientY : undefined;
      currentDeltaYRef.current = 0;
      didTriggerSearchHapticRef.current = false;
      didTriggerRefreshHapticRef.current = false;
      setPullDistance(0);
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!shouldHandleRef.current || startYRef.current === undefined) { return; }
      const touch = event.touches[0];
      if (!touch) { return; }
      const deltaY = touch.clientY - startYRef.current;
      const visualDeltaY = Math.min(MAX_PULL_VISUAL_PX, deltaY * VISUAL_PULL_DAMPING);
      if (deltaY <= 0) {
        currentDeltaYRef.current = 0;
        didTriggerSearchHapticRef.current = false;
        didTriggerRefreshHapticRef.current = false;
        setPullDistance(0);
        return;
      }
      event.preventDefault();
      currentDeltaYRef.current = visualDeltaY;
      if (
        currentDeltaYRef.current >= SEARCH_PULL_THRESHOLD_PX &&
        !didTriggerSearchHapticRef.current
      ) {
        triggerHaptic(12);
        didTriggerSearchHapticRef.current = true;
      }
      if (currentDeltaYRef.current < SEARCH_PULL_THRESHOLD_PX) {
        didTriggerSearchHapticRef.current = false;
      }
      if (
        currentDeltaYRef.current >= REFRESH_PULL_THRESHOLD_PX &&
        !didTriggerRefreshHapticRef.current
      ) {
        triggerHaptic(18);
        didTriggerRefreshHapticRef.current = true;
      }
      if (currentDeltaYRef.current < REFRESH_PULL_THRESHOLD_PX) {
        didTriggerRefreshHapticRef.current = false;
      }
      setPullDistance(visualDeltaY);
    };

    const onTouchEnd = () => {
      if (!shouldHandleRef.current) {
        startYRef.current = undefined;
        currentDeltaYRef.current = 0;
        setPullDistance(0);
        return;
      }
      const releasedDeltaY = currentDeltaYRef.current;
      shouldHandleRef.current = false;
      startYRef.current = undefined;
      currentDeltaYRef.current = 0;
      didTriggerSearchHapticRef.current = false;
      didTriggerRefreshHapticRef.current = false;
      setPullDistance(0);
      if (releasedDeltaY >= REFRESH_PULL_THRESHOLD_PX) {
        triggerHaptic(24);
        window.location.reload();
        return;
      }
      if (releasedDeltaY >= SEARCH_PULL_THRESHOLD_PX) {
        triggerHaptic(16);
        setIsCommandKOpen?.(true);
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      htmlStyle.overscrollBehaviorY = previousHtmlOverscroll;
      bodyStyle.overscrollBehaviorY = previousBodyOverscroll;
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [isCommandKOpen, setIsCommandKOpen]);

  const visualPull = Math.min(MAX_PULL_VISUAL_PX, pullDistance);
  const isVisible = visualPull > 0;
  const isRefreshReady = visualPull >= REFRESH_PULL_THRESHOLD_PX;
  const isSearchReady = visualPull >= SEARCH_PULL_THRESHOLD_PX;
  const ringProgress = Math.max(
    0,
    Math.min(1, visualPull / REFRESH_PULL_THRESHOLD_PX),
  );
  const label = isRefreshReady
    ? 'Release to refresh'
    : isSearchReady
      ? 'Release to search'
      : 'Pull to search';
  const sublabel = isRefreshReady
    ? 'Search ready'
    : 'Pull more to refresh';

  return (
    <div
      className={clsx(
        'pointer-events-none fixed inset-0 z-[80] transition-opacity duration-150',
        isVisible ? 'opacity-100' : 'opacity-0',
      )}
      aria-hidden="true"
    >
      <div className="absolute inset-0 bg-white/18 backdrop-blur-md dark:bg-black/18" />
      <div className="absolute inset-x-0 top-0 flex justify-center">
      <div
        className={clsx(
          'mt-2 flex min-w-[15rem] items-center gap-3 rounded-full border border-medium px-4 py-2.5',
          'bg-white/85 text-main shadow-lg shadow-black/10 backdrop-blur-xl',
          'dark:bg-black/70 dark:shadow-black/30',
          isRefreshReady && 'ring-1 ring-main/20',
        )}
        style={{
          transform: `translateY(${Math.max(0, visualPull * 0.55 - 20)}px) scale(${0.96 + Math.min(visualPull / 600, 0.06)})`,
        }}
      >
        <div className="flex size-7 items-center justify-center">
          <span className="relative block size-7">
            <svg
              className="absolute inset-0 -rotate-90"
              viewBox="0 0 28 28"
            >
              <circle
                cx="14"
                cy="14"
                r="11"
                fill="none"
                className="stroke-main/20"
                strokeWidth="1.5"
              />
              <circle
                cx="14"
                cy="14"
                r="11"
                fill="none"
                className="stroke-main transition-all duration-100"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeDasharray={`${2 * Math.PI * 11}`}
                strokeDashoffset={`${2 * Math.PI * 11 * (1 - ringProgress)}`}
              />
            </svg>
            <span className={clsx(
              'absolute inset-0 flex items-center justify-center text-main transition-transform duration-150',
              isRefreshReady && 'scale-105',
            )}>
              {isRefreshReady
                ? <IoRefresh size={14} />
                : <IconSearch includeTitle={false} />}
            </span>
          </span>
        </div>
        <div className="min-w-0">
          <div className="text-sm font-medium leading-none">{label}</div>
          <div className="mt-1 text-[11px] leading-none text-dim">{sublabel}</div>
        </div>
      </div>
      </div>
    </div>
  );
}

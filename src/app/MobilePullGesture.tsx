'use client';

import { useAppState } from '@/app/AppState';
import IconSearch from '@/components/icons/IconSearch';
import { clsx } from 'clsx/lite';
import { useEffect, useRef, useState } from 'react';

const SEARCH_PULL_THRESHOLD_PX = 88;
const REFRESH_PULL_THRESHOLD_PX = 168;
const MAX_PULL_START_SCROLL_Y = 4;
const MAX_PULL_VISUAL_PX = 184;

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
  const maxDeltaYRef = useRef(0);
  const shouldHandleRef = useRef(false);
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
      maxDeltaYRef.current = 0;
      setPullDistance(0);
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!shouldHandleRef.current || startYRef.current === undefined) { return; }
      const touch = event.touches[0];
      if (!touch) { return; }
      const deltaY = touch.clientY - startYRef.current;
      if (deltaY <= 0) {
        maxDeltaYRef.current = 0;
        setPullDistance(0);
        return;
      }
      event.preventDefault();
      maxDeltaYRef.current = Math.max(maxDeltaYRef.current, deltaY);
      setPullDistance(Math.min(MAX_PULL_VISUAL_PX, deltaY));
    };

    const onTouchEnd = () => {
      if (!shouldHandleRef.current) {
        startYRef.current = undefined;
        maxDeltaYRef.current = 0;
        setPullDistance(0);
        return;
      }
      const maxDeltaY = maxDeltaYRef.current;
      shouldHandleRef.current = false;
      startYRef.current = undefined;
      maxDeltaYRef.current = 0;
      setPullDistance(0);
      if (maxDeltaY >= REFRESH_PULL_THRESHOLD_PX) {
        window.location.reload();
        return;
      }
      if (maxDeltaY >= SEARCH_PULL_THRESHOLD_PX) {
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
  const label = isRefreshReady
    ? 'Release to refresh'
    : isSearchReady
      ? 'Release to search'
      : 'Pull to search';
  const sublabel = isRefreshReady
    ? 'Pull deeper for a full reload'
    : 'Keep pulling to refresh';

  return (
    <div
      className={clsx(
        'pointer-events-none fixed inset-x-0 top-0 z-[80] flex justify-center',
        'transition-opacity duration-150',
        isVisible ? 'opacity-100' : 'opacity-0',
      )}
      aria-hidden="true"
    >
      <div
        className={clsx(
          'mt-2 flex min-w-[13rem] items-center gap-3 rounded-full border border-medium px-3 py-2',
          'bg-white/85 text-main shadow-lg shadow-black/10 backdrop-blur-xl',
          'dark:bg-black/70 dark:shadow-black/30',
          isRefreshReady && 'ring-1 ring-main/20',
        )}
        style={{
          transform: `translateY(${Math.max(0, visualPull * 0.55 - 20)}px) scale(${0.96 + Math.min(visualPull / 600, 0.06)})`,
        }}
      >
        <div className={clsx(
          'flex size-7 items-center justify-center rounded-full border border-medium',
          isRefreshReady ? 'bg-main text-invert' : 'bg-dim',
        )}>
          <IconSearch includeTitle={false} />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-medium leading-none">{label}</div>
          <div className="mt-1 text-[11px] leading-none text-dim">{sublabel}</div>
        </div>
      </div>
    </div>
  );
}

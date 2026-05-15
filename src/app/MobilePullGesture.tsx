'use client';

import { useAppState } from '@/app/AppState';
import { useEffect, useRef } from 'react';

const SEARCH_PULL_THRESHOLD_PX = 64;
const REFRESH_PULL_THRESHOLD_PX = 128;
const MAX_PULL_START_SCROLL_Y = 4;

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

  useEffect(() => {
    const onTouchStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch) { return; }
      shouldHandleRef.current =
        window.scrollY <= MAX_PULL_START_SCROLL_Y &&
        !isCommandKOpen &&
        !isInteractiveElement(event.target);
      startYRef.current = shouldHandleRef.current ? touch.clientY : undefined;
      maxDeltaYRef.current = 0;
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!shouldHandleRef.current || startYRef.current === undefined) { return; }
      const touch = event.touches[0];
      if (!touch) { return; }
      const deltaY = touch.clientY - startYRef.current;
      if (deltaY <= 0) {
        maxDeltaYRef.current = 0;
        return;
      }
      maxDeltaYRef.current = Math.max(maxDeltaYRef.current, deltaY);
      if (maxDeltaYRef.current >= SEARCH_PULL_THRESHOLD_PX) {
        event.preventDefault();
      }
    };

    const onTouchEnd = () => {
      if (!shouldHandleRef.current) {
        startYRef.current = undefined;
        maxDeltaYRef.current = 0;
        return;
      }
      const maxDeltaY = maxDeltaYRef.current;
      shouldHandleRef.current = false;
      startYRef.current = undefined;
      maxDeltaYRef.current = 0;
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
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [isCommandKOpen, setIsCommandKOpen]);

  return null;
}

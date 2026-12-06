'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect } from 'react';
import {
  DETAIL_NAVIGATION_GRACE_MS,
  DETAIL_NAVIGATION_START_EVENT,
  type DetailNavigationDirection,
} from './detail-navigation-status';

// Keep this outside the component so it survives the page subtree being
// replaced by the App Router during an adjacent-media transition.
let adjacentNavigationStartedAt = 0;

export default function MediaDetailScrollReset() {
  const pathname = usePathname();
  useEffect(() => {
    const onNavigationStart = (event: Event) => {
      const direction = (
        event as CustomEvent<DetailNavigationDirection | null>
      ).detail;
      if (direction === 'next' || direction === 'previous') {
        adjacentNavigationStartedAt = Date.now();
      } else {
        adjacentNavigationStartedAt = 0;
      }
    };
    window.addEventListener(
      DETAIL_NAVIGATION_START_EVENT,
      onNavigationStart,
    );
    return () => window.removeEventListener(
      DETAIL_NAVIGATION_START_EVENT,
      onNavigationStart,
    );
  }, []);

  useLayoutEffect(() => {
    const isAdjacentMediaNavigation = adjacentNavigationStartedAt > 0 &&
      Date.now() - adjacentNavigationStartedAt <=
        DETAIL_NAVIGATION_GRACE_MS;
    adjacentNavigationStartedAt = 0;

    let frame: number | undefined;
    const scrollToTop = () => {
      if (window.location.pathname !== pathname || !window.scrollY) { return; }
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    };
    const resetDetailScroll = () => {
      if (window.location.pathname !== pathname) { return; }
      scrollToTop();
      if (frame !== undefined) { window.cancelAnimationFrame(frame); }
      // Chromium can apply the entry's saved offset after popstate, even
      // when this detail has already committed and scrolled to the top.
      frame = window.requestAnimationFrame(() => {
        frame = undefined;
        scrollToTop();
      });
    };
    // Swiping or using the detail page's previous/next controls changes the
    // media route with scroll={false}. Keep that viewport steady so the
    // directional media transition does not jump to the top on commit.
    // A normal entry or browser Back/Forward still resets to the detail top.
    if (!isAdjacentMediaNavigation) { resetDetailScroll(); }
    const onPopState = () => {
      adjacentNavigationStartedAt = 0;
      resetDetailScroll();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) { onPopState(); }
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      if (frame !== undefined) { window.cancelAnimationFrame(frame); }
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [pathname]);

  return null;
}

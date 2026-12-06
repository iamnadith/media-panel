'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import {
  reloadPreservingShuffle, SHUFFLE_RELOAD_NAVIGATING, SHUFFLE_RELOAD_PENDING,
  shouldRotateShuffleAfterNavigation,
} from '@/media/sort/reload';
import { rotateShuffleSeedAction } from '@/media/sort/shuffle-actions';
import {
  DETAIL_NAVIGATION_GRACE_MS, DETAIL_NAVIGATION_START_EVENT, getDetailNavigationVersion,
} from '@/media/detail-navigation-status';
import {
  currentHistoryKey, ensureLegacyHistoryTracking, getHeaderBackHref,
  subscribeToHistoryEntryChanges,
} from '@/utility/back-navigation';

// Mobile Safari/Chrome can restore the document from a frozen compositor
// state while leaving the App Router tree mounted but visually blank. Keep
// this recovery at the root so it covers public, admin, and detail pages.
export default function PageResumeRecovery() {
  const router = useRouter();
  const hiddenAtRef = useRef<number | undefined>(undefined);
  const recoveringRef = useRef(false);
  const checkedShuffleNavigation = useRef(false);
  const pendingShuffleObserver = useRef<MutationObserver | undefined>(undefined);

  useEffect(() => {
    const root = document.documentElement;
    if (!root.hasAttribute(SHUFFLE_RELOAD_PENDING)) { return; }
    ensureLegacyHistoryTracking();
    const entryKey = currentHistoryKey();
    const url = window.location.pathname + window.location.search;
    const clear = () => {
      pendingShuffleObserver.current?.disconnect();
      pendingShuffleObserver.current = undefined;
      root.removeAttribute(SHUFFLE_RELOAD_NAVIGATING);
      root.removeAttribute(SHUFFLE_RELOAD_PENDING);
    };
    const unsubscribe = subscribeToHistoryEntryChanges(() => {
      if (entryKey !== currentHistoryKey() ||
          url !== window.location.pathname + window.location.search) { clear(); }
    });
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) { clear(); } };
    window.addEventListener('pageshow', onPageShow);
    return () => {
      unsubscribe();
      window.removeEventListener('pageshow', onPageShow);
      pendingShuffleObserver.current?.disconnect();
    };
  }, []);

  useEffect(() => {
    if (checkedShuffleNavigation.current) { return; }
    checkedShuffleNavigation.current = true;
    // A proxy can strip browser cache directives. The browser can still
    // identify its own reload and ask for a fresh order once.
    const root = document.documentElement;
    if (root.hasAttribute(SHUFFLE_RELOAD_NAVIGATING)) { return; }
    const finish = () => root.removeAttribute(SHUFFLE_RELOAD_PENDING);
    const pendingFeed = root.getAttribute(SHUFFLE_RELOAD_PENDING);
    const isShuffleFeed = pendingFeed === 'grid' || pendingFeed === 'full' ||
      Boolean(document.querySelector('[data-shuffle-feed]'));
    // Cookie writes from this action also refresh the current route. Ordinary
    // page reloads must skip that second render and leave their scroll alone.
    if (!shouldRotateShuffleAfterNavigation() || !isShuffleFeed) { finish(); return; }
    void rotateShuffleSeedAction()
      .then(seed => {
        if (!root.hasAttribute(SHUFFLE_RELOAD_PENDING)) { return; }
        const revealOnNewOrder = () => {
          const feed = document.querySelector('[data-shuffle-feed]');
          if (root.hasAttribute(SHUFFLE_RELOAD_PENDING) &&
              feed?.getAttribute('data-shuffle-feed') !== seed) { return; }
          observer.disconnect();
          pendingShuffleObserver.current = undefined;
          finish();
        };
        const observer = new MutationObserver(revealOnNewOrder);
        pendingShuffleObserver.current = observer;
        // Watch only the pending reload, including a possible route change
        // that replaces the feed element instead of updating it in place.
        observer.observe(root, {
          childList: true, subtree: true, attributes: true,
          attributeFilter: ['data-shuffle-feed', SHUFFLE_RELOAD_PENDING],
        });
        revealOnNewOrder();
      }, error => {
        console.error('Failed to reshuffle', error);
        finish();
      });
  }, []);

  useEffect(() => {
    let recoveryTimer: number | undefined;
    let recoveryFrame: number | undefined;
    let fallbackTimer: number | undefined;
    let resetTimer: number | undefined;
    let lastNavigationAt = -Infinity;
    let hasNavigatedInDocument = false;

    const clearTimers = () => {
      if (recoveryTimer !== undefined) {
        window.clearTimeout(recoveryTimer);
        recoveryTimer = undefined;
      }
      if (recoveryFrame !== undefined) {
        window.cancelAnimationFrame(recoveryFrame);
        recoveryFrame = undefined;
      }
      if (fallbackTimer !== undefined) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = undefined;
      }
      if (resetTimer !== undefined) {
        window.clearTimeout(resetTimer);
        resetTimer = undefined;
      }
    };

    const onPageHide = () => {
      hiddenAtRef.current = Date.now();
      recoveringRef.current = false;
      clearTimers();
    };

    const onNavigation = () => {
      lastNavigationAt = Date.now();
      hasNavigatedInDocument = true;
      recoveringRef.current = false;
      clearTimers();
    };

    const recover = (force = false) => {
      if (document.visibilityState === 'hidden') {
        onPageHide();
        return;
      }
      const hiddenFor = hiddenAtRef.current
        ? Date.now() - hiddenAtRef.current
        : 0;
      // iOS may emit pageshow/focus without a preceding visibilitychange. The
      // pagehide/freeze handlers below seed hiddenAtRef for that path. Keep a
      // short hidden interval recorded until the next lifecycle event so a
      // duplicate early visibility event cannot consume the only recovery
      // signal.
      if (!force && hiddenAtRef.current === undefined) { return; }
      if (!force && hiddenFor < 500) { return; }
      hiddenAtRef.current = undefined;
      if (recoveringRef.current ||
          Date.now() - lastNavigationAt < DETAIL_NAVIGATION_GRACE_MS) { return; }
      recoveringRef.current = true;
      clearTimers();
      const entry = currentHistoryKey();
      const href = window.location.href;
      const navigation = getDetailNavigationVersion();
      const isSameVisibleEntry = () => document.visibilityState !== 'hidden' &&
        href === window.location.href && entry === currentHistoryKey() &&
        navigation === getDetailNavigationVersion();

      // Let the browser restore its viewport/compositor before asking Next to
      // reconcile the RSC tree. This avoids refreshing into the same black
      // frame seen immediately after an iOS lock/unlock transition.
      recoveryTimer = window.setTimeout(() => {
        recoveryTimer = undefined;
        recoveryFrame = window.requestAnimationFrame(() => {
          recoveryFrame = window.requestAnimationFrame(() => {
            recoveryFrame = undefined;
            if (!isSameVisibleEntry()) {
              recoveringRef.current = false;
              return;
            }
            const content = document.querySelector('[data-page-content]');
            const hasRenderedContent = Boolean(
              content && content.firstElementChild &&
              content.getBoundingClientRect().height > 0,
            );
            // DOM geometry can be healthy while iOS still presents a stale
            // black/white compositor layer. Nudge that layer with a tiny
            // compositor-only animation; unlike the old display toggle this
            // does not synchronously re-layout every image and video.
            if (hasRenderedContent) {
              const surface = document.body;
              if (typeof surface.animate === 'function') {
                const repaint = surface.animate([
                  { opacity: 0.999 },
                  { opacity: 1 },
                ], {
                  duration: 1,
                  iterations: 1,
                });
                void repaint.finished.then(
                  () => repaint.cancel(),
                  () => undefined,
                );
              }
              recoveringRef.current = false;
              return;
            }
            // iOS can keep a stale composited layer after a tab resumes even
            // though the React tree still contains all of its content. A
            // short display toggle forces that layer to be rebuilt without
            // throwing away the current route or scroll position.
            const root = document.documentElement;
            root.style.display = 'none';
            void root.offsetHeight;
            root.style.display = '';
            window.dispatchEvent(new Event('resize'));
            // Do not refresh every route after a normal mobile resume. A
            // refresh recreates grid data and jumps the user to the top even
            // when the existing tree only needed a compositor repaint.
            // Refresh is reserved for a genuinely missing/empty route tree.
            if (!hasRenderedContent) {
              try {
                router.refresh();
              } catch {
                // A route can be tearing down at the same time; pageshow will
                // deliver another opportunity on the next resume.
              }
            }
            // A hard refresh can replace a route while its history entry is
            // still being restored. An existing trail keeps soft recovery.
            fallbackTimer = window.setTimeout(() => {
              fallbackTimer = undefined;
              const currentContent = document.querySelector('[data-page-content]');
              if (!hasNavigatedInDocument && !getHeaderBackHref() &&
                  isSameVisibleEntry() && (
                !currentContent ||
                !currentContent.firstElementChild ||
                currentContent.getBoundingClientRect().height === 0
              )) {
                reloadPreservingShuffle();
              }
              recoveringRef.current = false;
            }, 1_500);
          });
        });
      }, 120);

      // Keep the guard scoped to this resume event. A tab can be locked and
      // unlocked repeatedly; one successful recovery must not disable all
      // future recovery attempts for the lifetime of the page.
      resetTimer = window.setTimeout(() => {
        resetTimer = undefined;
        recoveringRef.current = false;
      }, 2_000);
    };

    const onVisibilityChange = () => recover();
    const onPageShow = (event: PageTransitionEvent) =>
      recover(event.persisted || hiddenAtRef.current !== undefined);
    const onFreeze = () => onPageHide();
    const onFocus = () => {
      if (hiddenAtRef.current !== undefined) { recover(true); }
    };
    const onResume = () => recover(true);

    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('freeze', onFreeze);
    document.addEventListener('resume', onResume);
    window.addEventListener(DETAIL_NAVIGATION_START_EVENT, onNavigation);
    window.addEventListener('popstate', onNavigation, true);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('focus', onFocus);
    return () => {
      clearTimers();
      recoveringRef.current = false;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('freeze', onFreeze);
      document.removeEventListener('resume', onResume);
      window.removeEventListener(DETAIL_NAVIGATION_START_EVENT, onNavigation);
      window.removeEventListener('popstate', onNavigation, true);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('focus', onFocus);
    };
  }, [router]);

  return null;
}

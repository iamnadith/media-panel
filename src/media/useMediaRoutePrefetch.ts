'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef } from 'react';
import { getDetailNavigationVersion } from './detail-navigation-status';

const HOVER_PREFETCH_DELAY_MS = 120;

export default function useMediaRoutePrefetch(href?: string) {
  const router = useRouter();
  const cancelHover = useRef<(() => void) | undefined>(undefined);
  const cancel = useCallback(() => { cancelHover.current?.(); }, []);
  useEffect(() => cancel, [cancel, href]);

  return {
    cancel,
    onHover: (link: HTMLAnchorElement) => {
      if (!href) { return; }
      cancel();
      const navigationVersion = getDetailNavigationVersion();
      let timer: number;
      const stop = () => {
        window.clearTimeout(timer);
        window.removeEventListener('scroll', onScroll, true);
        cancelHover.current = undefined;
      };
      const schedule = () => {
        timer = window.setTimeout(() => {
          stop();
          if (link.isConnected && navigationVersion === getDetailNavigationVersion()) {
            router.prefetch(href);
          }
        }, HOVER_PREFETCH_DELAY_MS);
      };
      const onScroll = (event: Event) => {
        if (event.target instanceof Element && !event.target.contains(link)) { return; }
        // Wait for a scroll to settle before warming the link under the pointer.
        window.clearTimeout(timer);
        schedule();
      };
      cancelHover.current = stop;
      window.addEventListener('scroll', onScroll, { passive: true, capture: true });
      schedule();
    },
    onFocusVisible: () => {
      if (!href) { return; }
      cancel();
      router.prefetch(href);
    },
  };
}

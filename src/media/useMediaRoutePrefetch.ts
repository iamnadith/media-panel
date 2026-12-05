'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { getDetailNavigationVersion } from './detail-navigation-status';

const HOVER_PREFETCH_DELAY_MS = 120;

export default function useMediaRoutePrefetch(href?: string) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), [href]);

  const cancel = () => clearTimeout(timer.current);
  return {
    cancel,
    onHover: () => {
      if (!href) { return; }
      cancel();
      const navigationVersion = getDetailNavigationVersion();
      // Scrolling may move several links under a stationary pointer. A route
      // that is already leaving can also keep its links mounted temporarily.
      timer.current = setTimeout(() => {
        if (navigationVersion === getDetailNavigationVersion()) {
          router.prefetch(href);
        }
      }, HOVER_PREFETCH_DELAY_MS);
    },
    onFocusVisible: () => {
      if (!href) { return; }
      cancel();
      router.prefetch(href);
    },
  };
}

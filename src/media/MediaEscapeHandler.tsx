'use client';

import { getEscapePath } from '@/app/path';
import { useRouter, usePathname } from 'next/navigation';
import { useCallback, useEffect } from 'react';
import useEscapeHandler from '../utility/useEscapeHandler';
import {
  ensureLegacyHistoryTracking,
  goBackOrReplace,
} from '@/utility/back-navigation';
import { guardMediaHistoryScroll } from './useMediaScrollRestoration';
import { announceMediaNavigationStart } from './detail-navigation-status';

export default function MediaEscapeHandler() {
  const router = useRouter();
 
  const pathname = usePathname();

  useEffect(() => {
    ensureLegacyHistoryTracking();
    window.addEventListener('popstate', guardMediaHistoryScroll, true);
    return () => window.removeEventListener('popstate', guardMediaHistoryScroll, true);
  }, []);

  const escapePath = getEscapePath(pathname);

  const onKeyDown = useCallback((event: KeyboardEvent) => {
    if (!escapePath || event.repeat || event.defaultPrevented ||
      document.fullscreenElement ||
      document.querySelector('[aria-modal="true"], [role="menu"], .viewer-in')) { return; }
    announceMediaNavigationStart();
    goBackOrReplace(router, escapePath);
  }, [escapePath, router]);

  useEscapeHandler({ onKeyDown });

  return null;
}

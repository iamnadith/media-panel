'use client';

import { usePathname } from 'next/navigation';
import { useLayoutEffect } from 'react';

export default function MediaDetailScrollReset() {
  const pathname = usePathname();
  useLayoutEffect(() => {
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
    resetDetailScroll();
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) { resetDetailScroll(); }
    };
    window.addEventListener('popstate', resetDetailScroll);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      if (frame !== undefined) { window.cancelAnimationFrame(frame); }
      window.removeEventListener('popstate', resetDetailScroll);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [pathname]);

  return null;
}

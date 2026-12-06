'use client';

import { usePathname } from 'next/navigation';
import { useLayoutEffect } from 'react';

export default function MediaDetailScrollReset() {
  const pathname = usePathname();
  useLayoutEffect(() => {
    const scrollToTop = () => {
      if (window.location.pathname !== pathname || !window.scrollY) { return; }
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    };
    // Reset before paint when the detail commits. Popstate also handles Back
    // to a different history entry with the same detail pathname.
    scrollToTop();
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) { scrollToTop(); }
    };
    window.addEventListener('popstate', scrollToTop);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      window.removeEventListener('popstate', scrollToTop);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [pathname]);

  return null;
}

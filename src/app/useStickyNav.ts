import clsx from 'clsx/lite';
import { type RefObject, useEffect, useState } from 'react';

const INITIAL_NAV_STATE = { sticky: false, hidden: false, animate: false };

export default function useStickyNav(
  ref: RefObject<HTMLElement | null>,
  isEnabled = true,
) {
  const [state, setState] = useState(INITIAL_NAV_STATE);

  useEffect(() => {
    let nav: HTMLElement | null = null;
    let navHeight = 0;
    let previousY = 0;
    let scrollingDown = true;
    let previousState = INITIAL_NAV_STATE;

    function updateNav() {
      const scrollY = window.scrollY;
      if (scrollY !== previousY) {
        // A decreasing position can be the browser clamping the bottom after
        // a resize. Normal downward scrolling needs no document layout read.
        scrollingDown = scrollY > previousY ||
          previousY > document.documentElement.scrollHeight - window.innerHeight;
        previousY = scrollY;
      }
      const sticky = scrollY > navHeight || !scrollingDown;
      const hidden = sticky && scrollingDown;
      const animate = sticky && (scrollY > navHeight * 2 || !scrollingDown);
      if (previousState.sticky === sticky && previousState.hidden === hidden &&
        previousState.animate === animate) { return; }
      previousState = { sticky, hidden, animate };
      setState(previousState);
    }

    const onResize = () => {
      if (ref.current !== nav) {
        if (nav) { resizeObserver?.unobserve(nav); }
        nav = ref.current;
        if (nav) { resizeObserver?.observe(nav, { box: 'border-box' }); }
      }
      navHeight = nav?.clientHeight ?? 0;
      updateNav();
    };
    const resizeObserver = typeof ResizeObserver === 'undefined'
      ? undefined : new ResizeObserver(onResize);
    const onScroll = () => {
      if (ref.current !== nav) { onResize(); }
      else { updateNav(); }
    };

    onResize();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
    };
  }, [ref]);

  const isNavSticky = isEnabled && state.sticky;
  const shouldHideStickyNav = isNavSticky && state.hidden;

  return {
    classNameStickyContainer: clsx(
      isNavSticky && 'sticky top-0 z-40 pointer-events-none',
    ),
    classNameStickyNav: clsx(
      shouldHideStickyNav
        ? 'translate-y-[-100%] focus-within:translate-y-0'
        : 'translate-y-0',
      isNavSticky && state.animate && 'transition-transform duration-200',
    ),
    isNavVisible: !shouldHideStickyNav,
  };
};

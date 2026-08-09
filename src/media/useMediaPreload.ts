'use client';

import { RefObject, useEffect, useState } from 'react';

// Load upcoming media before it is seen, then release it shortly after it has
// left the viewport. This gives the browser a predictable, scroll-ordered
// loading window without keeping the whole feed mounted.
const PRELOAD_AHEAD_PX = 700;
const RELEASE_BEHIND_PX = 250;
const ROOT_MARGIN = `${PRELOAD_AHEAD_PX}px 0px ${RELEASE_BEHIND_PX}px 0px`;

const isInPreloadRange = (element: HTMLElement) => {
  const { bottom, left, right, top } = element.getBoundingClientRect();
  return bottom > -RELEASE_BEHIND_PX &&
    right > 0 &&
    top < window.innerHeight + PRELOAD_AHEAD_PX &&
    left < window.innerWidth;
};

export default function useMediaPreload({
  ref,
  enabled = true,
}: {
  ref: RefObject<HTMLElement | null>
  enabled?: boolean
}) {
  const [isInRange, setIsInRange] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element) {
      setIsInRange(false);
      return;
    }

    const update = () => setIsInRange(isInPreloadRange(element));
    update();
    const observer = typeof IntersectionObserver === 'undefined'
      ? undefined
      : new IntersectionObserver(entries => {
        setIsInRange(Boolean(entries[0]?.isIntersecting));
      }, { root: null, rootMargin: ROOT_MARGIN, threshold: 0 });
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [enabled, ref]);

  return isInRange;
}

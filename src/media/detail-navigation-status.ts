export type DetailNavigationDirection = 'previous' | 'next';

export const DETAIL_NAVIGATION_START_EVENT = 'media-detail-navigation-start';
export const DETAIL_NAVIGATION_GRACE_MS = 4_000;

let lastDetailNavigationDirection: DetailNavigationDirection = 'next';
let detailNavigationVersion = 0;

export const getLastDetailNavigationDirection = () => lastDetailNavigationDirection;
export const getDetailNavigationVersion = () => detailNavigationVersion;

export const announceDetailNavigationStart = (
  direction?: DetailNavigationDirection,
) => {
  detailNavigationVersion++;
  if (direction) { lastDetailNavigationDirection = direction; }
  window.dispatchEvent(new CustomEvent<DetailNavigationDirection | null>(
    DETAIL_NAVIGATION_START_EVENT,
    { detail: direction },
  ));
};

export const announceMediaNavigationStart = () => announceDetailNavigationStart();

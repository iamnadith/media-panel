export type DetailNavigationDirection = 'previous' | 'next';

export const DETAIL_NAVIGATION_START_EVENT = 'media-detail-navigation-start';
export const DETAIL_NAVIGATION_GRACE_MS = 4_000;

let lastDetailNavigationDirection: DetailNavigationDirection = 'next';

export const getLastDetailNavigationDirection = () => lastDetailNavigationDirection;

export const announceDetailNavigationStart = (
  direction?: DetailNavigationDirection,
) => {
  if (direction) { lastDetailNavigationDirection = direction; }
  window.dispatchEvent(new CustomEvent<DetailNavigationDirection | null>(
    DETAIL_NAVIGATION_START_EVENT,
    { detail: direction },
  ));
};

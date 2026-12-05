export type DetailNavigationDirection = 'previous' | 'next';

export const DETAIL_NAVIGATION_START_EVENT = 'media-detail-navigation-start';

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

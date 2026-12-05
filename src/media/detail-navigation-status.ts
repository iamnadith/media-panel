export type DetailNavigationDirection = 'previous' | 'next';

export const DETAIL_NAVIGATION_START_EVENT = 'media-detail-navigation-start';

let lastDetailNavigationDirection: DetailNavigationDirection = 'next';

export const getLastDetailNavigationDirection = () => lastDetailNavigationDirection;

export const announceDetailNavigationStart = (
  direction: DetailNavigationDirection,
) => {
  lastDetailNavigationDirection = direction;
  window.dispatchEvent(new CustomEvent<DetailNavigationDirection>(
    DETAIL_NAVIGATION_START_EVENT,
    { detail: direction },
  ));
};

import { PATH_ROOT } from '@/app/path';
import { getHeaderBackHref } from '@/utility/back-navigation';
import { announceMediaNavigationStart } from './detail-navigation-status';

export const MEDIA_FEED_ROUTE_STORAGE_KEY = 'media-panel:last-feed-route';

export const isMediaFeedRoute = (pathname: string) =>
  pathname === PATH_ROOT || /^\/(?:grid|full)(?:\/(?:shuffle|taken-at|uploaded-at|chromatic)(?:\/(?:ascending|descending))?)?$/.test(pathname);

export const rememberMediaFeedRoute = (pathname: string) => {
  if (typeof window === 'undefined' || !isMediaFeedRoute(pathname)) { return; }
  try { window.sessionStorage.setItem(MEDIA_FEED_ROUTE_STORAGE_KEY, pathname); } catch {}
};

export const getMediaFeedReturnRoute = () => {
  if (typeof window === 'undefined') { return PATH_ROOT; }
  try {
    const pathname = window.sessionStorage.getItem(MEDIA_FEED_ROUTE_STORAGE_KEY);
    return pathname && isMediaFeedRoute(pathname) ? pathname : PATH_ROOT;
  } catch {
    return PATH_ROOT;
  }
};
export const returnToMediaFeed = (router: {
  back(): void
  replace(href: string, options: { scroll: boolean }): void
}) => {
  const route = getMediaFeedReturnRoute();
  const backPath = getHeaderBackHref()?.split(/[?#]/, 1)[0];
  announceMediaNavigationStart();
  if (backPath === route) {
    router.back();
  } else {
    router.replace(route, { scroll: false });
  }
};

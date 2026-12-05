import { deleteCookie, getCookie, storeCookie } from '@/utility/cookie';
import { PRESERVE_SHUFFLE_ON_RELOAD_COOKIE, SHUFFLE_ROTATED_ON_RELOAD_COOKIE } from '.';

export const shouldRotateShuffleAfterNavigation = () => {
  const preserve = getCookie(PRESERVE_SHUFFLE_ON_RELOAD_COOKIE) === '1';
  const alreadyRotated = getCookie(SHUFFLE_ROTATED_ON_RELOAD_COOKIE) === '1';
  if (preserve) { deleteCookie(PRESERVE_SHUFFLE_ON_RELOAD_COOKIE); }
  if (alreadyRotated) { deleteCookie(SHUFFLE_ROTATED_ON_RELOAD_COOKIE); }
  const [navigation] = performance.getEntriesByType?.('navigation') ?? [];
  return !preserve && !alreadyRotated &&
    (navigation as PerformanceNavigationTiming | undefined)?.type === 'reload';
};

export const reloadPreservingShuffle = () => {
  storeCookie(PRESERVE_SHUFFLE_ON_RELOAD_COOKIE, '1', '/', 10);
  window.location.reload();
};

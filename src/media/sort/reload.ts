import { deleteCookie, getCookie, storeCookie } from '@/utility/cookie';
import { PRESERVE_SHUFFLE_ON_RELOAD_COOKIE, SHUFFLE_ROTATED_ON_RELOAD_COOKIE } from '.';

export const SHUFFLE_RELOAD_PENDING = 'data-shuffle-reload-pending';

// Inline before the feed to catch reloads whose browser headers did not reach
// the server. Only Shuffle feeds opt into the pending display state.
export const SHUFFLE_RELOAD_BEFORE_PAINT = `(() => {
  const navigation = performance.getEntriesByType?.('navigation')[0];
  if (navigation?.type !== 'reload') return;
  const [, page, sort] = location.pathname.split('/');
  if (page !== 'search' && !((page === 'grid' || page === 'full') && sort === 'shuffle')) return;
  const cookies = document.cookie.split(';').map(cookie => cookie.trim());
  if (cookies.includes('${PRESERVE_SHUFFLE_ON_RELOAD_COOKIE}=1') ||
      cookies.includes('${SHUFFLE_ROTATED_ON_RELOAD_COOKIE}=1')) return;
  const root = document.documentElement;
  root.setAttribute('${SHUFFLE_RELOAD_PENDING}', '');
  setTimeout(() => root.removeAttribute('${SHUFFLE_RELOAD_PENDING}'), 15000);
})();`;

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

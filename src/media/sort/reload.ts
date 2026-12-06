import { deleteCookie, getCookie, storeCookie } from '@/utility/cookie';
import {
  PRESERVE_SHUFFLE_ON_RELOAD_COOKIE, SHUFFLE_RELOAD_REQUEST_COOKIE, SHUFFLE_ROTATED_ON_RELOAD_COOKIE,
} from '.';

export const SHUFFLE_RELOAD_PENDING = 'data-shuffle-reload-pending';
export const SHUFFLE_RELOAD_NAVIGATING = 'data-shuffle-reload-navigating';

// The root reload script runs before the feed HTML. If it is replacing an
// old order, leave the continuation to the client once the new seed commits.
export const SHUFFLE_GRID_PRELOAD = `(() => {
  if (document.documentElement.hasAttribute('${SHUFFLE_RELOAD_PENDING}')) return;
  const href = document.currentScript?.getAttribute('data-grid-next-page');
  if (!href) return;
  const link = document.createElement('link');
  link.rel = 'preload';
  link.as = 'fetch';
  link.crossOrigin = 'anonymous';
  link.setAttribute('fetchpriority', 'low');
  link.href = href;
  document.head.appendChild(link);
})();`;

// Inline before the feed to catch reloads whose browser headers did not reach
// the server. Only Shuffle feeds opt into the pending display state.
export const SHUFFLE_RELOAD_BEFORE_PAINT = `(() => {
  const navigation = performance.getEntriesByType?.('navigation')[0];
  if (navigation?.type === 'back_forward') return;
  const [, page, sort] = location.pathname.split('/');
  if (page !== 'search' && !((page === 'grid' || page === 'full') && sort === 'shuffle')) return;
  const readCookies = () => document.cookie.split(';').map(cookie => cookie.trim());
  const cookies = readCookies();
  const ticket = '${SHUFFLE_RELOAD_REQUEST_COOKIE}=' + encodeURIComponent(location.pathname + location.search);
  const alreadyRequested = cookies.includes(ticket);
  if (navigation?.type !== 'reload' && !alreadyRequested) return;
  if (cookies.includes('${PRESERVE_SHUFFLE_ON_RELOAD_COOKIE}=1') ||
      cookies.includes('${SHUFFLE_ROTATED_ON_RELOAD_COOKIE}=1')) return;
  const root = document.documentElement;
  root.setAttribute('${SHUFFLE_RELOAD_PENDING}', page);
  setTimeout(() => root.removeAttribute('${SHUFFLE_RELOAD_PENDING}'), 15000);
  if (alreadyRequested || page === 'search') return;
  try {
    document.cookie = ticket + ';Path=/;Max-Age=20;SameSite=Lax';
    if (readCookies().includes(ticket)) {
      root.setAttribute('${SHUFFLE_RELOAD_NAVIGATING}', '');
      location.reload();
    }
  } catch {
    root.removeAttribute('${SHUFFLE_RELOAD_NAVIGATING}');
    document.cookie = '${SHUFFLE_RELOAD_REQUEST_COOKIE}=;Path=/;Max-Age=0';
  }
})();`;

export const shouldRotateShuffleAfterNavigation = () => {
  const preserve = getCookie(PRESERVE_SHUFFLE_ON_RELOAD_COOKIE) === '1';
  const alreadyRotated = getCookie(SHUFFLE_ROTATED_ON_RELOAD_COOKIE) === '1';
  const requested = getCookie(SHUFFLE_RELOAD_REQUEST_COOKIE) ===
    encodeURIComponent(window.location.pathname + window.location.search);
  if (preserve) { deleteCookie(PRESERVE_SHUFFLE_ON_RELOAD_COOKIE); }
  if (alreadyRotated) { deleteCookie(SHUFFLE_ROTATED_ON_RELOAD_COOKIE); }
  if (requested) { deleteCookie(SHUFFLE_RELOAD_REQUEST_COOKIE); }
  const [navigation] = performance.getEntriesByType?.('navigation') ?? [];
  const type = (navigation as PerformanceNavigationTiming | undefined)?.type;
  return !preserve && !alreadyRotated && type !== 'back_forward' &&
    (requested || type === 'reload');
};

export const reloadPreservingShuffle = () => {
  storeCookie(PRESERVE_SHUFFLE_ON_RELOAD_COOKIE, '1', '/', 10);
  window.location.reload();
};

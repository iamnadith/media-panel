import { storeCookie } from '@/utility/cookie';
import { PRESERVE_SHUFFLE_ON_RELOAD_COOKIE } from '.';

export const reloadPreservingShuffle = () => {
  storeCookie(PRESERVE_SHUFFLE_ON_RELOAD_COOKIE, '1', '/', 10);
  window.location.reload();
};

'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { createShuffleSeed, SHUFFLE_SEED_COOKIE, shuffleCookieOptions } from './shuffle';
import { getPathForSortBy } from './path';

export async function rotateShuffleSeedAction() {
  const [store, requestHeaders] = await Promise.all([cookies(), headers()]);
  const secure = requestHeaders.get('origin')?.startsWith('https://') ?? false;
  const seed = createShuffleSeed();
  store.set(SHUFFLE_SEED_COOKIE, seed, shuffleCookieOptions(secure));
  return seed;
}

export async function selectShuffleAction(path: string) {
  const grid = getPathForSortBy('/grid', 'shuffle');
  const full = getPathForSortBy('/full', 'shuffle');
  if (path !== grid && path !== full) { throw new Error('Invalid Shuffle route'); }
  await rotateShuffleSeedAction();
  redirect(path);
}

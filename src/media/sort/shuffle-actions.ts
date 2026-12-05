'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { createShuffleSeed, SHUFFLE_SEED_COOKIE, shuffleCookieOptions } from './shuffle';
import { getPathForSortBy } from './path';
import { MEDIA_SORT_COOKIE, SORT_BY_OPTIONS, type SortBy } from '.';
import { setMediaSortPreferenceAction } from '@/auth/actions';

async function saveBrowserSort(sortBy: SortBy) {
  const [store, requestHeaders] = await Promise.all([cookies(), headers()]);
  const secure = requestHeaders.get('origin')?.startsWith('https://') ?? false;
  store.set(MEDIA_SORT_COOKIE, sortBy, shuffleCookieOptions(secure));
  await setMediaSortPreferenceAction(sortBy).catch(() => undefined);
}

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
  await Promise.all([rotateShuffleSeedAction(), saveBrowserSort('shuffle')]);
  redirect(path);
}

export async function selectOrderedSortAction(path: string) {
  const view = path.startsWith('/grid/') ? '/grid' : '/full';
  const sort = SORT_BY_OPTIONS.find(({ sortBy }) =>
    sortBy !== 'shuffle' && getPathForSortBy(view, sortBy) === path);
  if (!sort) { throw new Error('Invalid ordered sort route'); }
  await saveBrowserSort(sort.sortBy);
  redirect(view);
}

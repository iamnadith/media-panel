'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth } from '@/auth/server';
import { getShuffleHistoryCookie, getShuffleOwner, SHUFFLE_OWNER_COOKIE, SHUFFLE_SEED_COOKIE, shuffleCookieOptions } from './shuffle';
import {
  getRecentShuffleSeeds, SHUFFLE_SEED_HISTORY_MAX_AGE, takeMixedShuffleSeed,
} from './shuffle-mixing';
import { getPathForSortBy } from './path';
import { getOrderedSortSelection, MEDIA_SORT_COOKIE, type SortBy } from '.';
import { setMediaSortPreferenceAction } from '@/auth/actions';

async function saveBrowserSort(sortBy: SortBy) {
  const [store, requestHeaders] = await Promise.all([cookies(), headers()]);
  const secure = requestHeaders.get('origin')?.startsWith('https://') ?? false;
  store.set(MEDIA_SORT_COOKIE, sortBy, shuffleCookieOptions(secure));
  await setMediaSortPreferenceAction(sortBy).catch(() => undefined);
}

export async function rotateShuffleSeedAction() {
  const [store, requestHeaders, session] = await Promise.all([cookies(), headers(), auth()]);
  const secure = requestHeaders.get('origin')?.startsWith('https://') ?? false;
  const owner = getShuffleOwner(session?.user?.status === 'active' && !session.user.twoFactorPending
    ? session.user.id : undefined);
  const ownerChanged = owner !== store.get(SHUFFLE_OWNER_COOKIE)?.value;
  const historyCookie = getShuffleHistoryCookie(owner);
  const previousSeeds = getRecentShuffleSeeds(
    ownerChanged ? undefined : store.get(SHUFFLE_SEED_COOKIE)?.value, store.get(historyCookie)?.value,
  );
  const seed = takeMixedShuffleSeed(previousSeeds, owner);
  const options = shuffleCookieOptions(secure);
  store.set(SHUFFLE_SEED_COOKIE, seed, options);
  if (ownerChanged) {
    store.set(SHUFFLE_OWNER_COOKIE, owner ?? '', owner ? options : { ...options, maxAge: 0 });
  }
  const history = getRecentShuffleSeeds(seed, previousSeeds.join('.'));
  store.set(historyCookie, history.join('.'), {
    ...options, maxAge: SHUFFLE_SEED_HISTORY_MAX_AGE,
  });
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
  const sort = getOrderedSortSelection(path);
  if (!sort) { throw new Error('Invalid ordered sort route'); }
  await saveBrowserSort(sort.sortBy);
  redirect(sort.destination);
}

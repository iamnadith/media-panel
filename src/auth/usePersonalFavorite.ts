'use client';

import { useCallback, useEffect, useState } from 'react';
import useSWR, { unstable_serialize, useSWRConfig } from 'swr';
import { useAppMediaState } from '@/app/AppState';
import { toastWarning } from '@/toast';
import {
  activeFavoriteWrites, clearFavoriteWrite, FAVORITE_WRITE_DEFERRED, FavoriteWriteRejected,
  favoriteWriteKey, getSavedFavoriteWrites, sendFavoriteWrite, storeFavoriteWrite,
  type FavoriteWrite,
} from './favorite-write-queue';

const PERSONAL_FAVORITES_KEY = 'PERSONAL_FAVORITES';
const favoriteSets = new WeakMap<string[], ReadonlySet<string>>();
const favoritesKey = (account: string): [string, string] =>
  [PERSONAL_FAVORITES_KEY, account];

export function hasPersonalFavorite(ids: string[] | undefined, mediaId?: string) {
  if (!ids || !mediaId) { return false; }
  let favorites = favoriteSets.get(ids);
  if (!favorites) {
    favorites = new Set(ids);
    favoriteSets.set(ids, favorites);
  }
  return favorites.has(mediaId);
}

class FavoritesAccountUnavailable extends Error {}

async function fetchPersonalFavoriteIds([, email]: [string, string]): Promise<string[]> {
  const response = await fetch('/api/media/favorites', {
    headers: { 'x-favorites-account': encodeURIComponent(email) },
  });
  if (response.status === 401) { throw new FavoritesAccountUnavailable(); }
  if (!response.ok) { throw new Error('Could not load favorites'); }
  return response.json();
}

const updateFavoriteIds = (
  ids: string[] | undefined,
  mediaId: string,
  isFavorite: boolean,
) => isFavorite
  ? Array.from(new Set([mediaId, ...(ids ?? [])]))
  : (ids ?? []).filter(id => id !== mediaId);

export function FavoriteSaveRecovery() {
  const { isUserSignedIn, userEmail } = useAppMediaState();
  const { cache, mutate } = useSWRConfig();

  useEffect(() => {
    if (!isUserSignedIn || !userEmail) { return; }
    let disposed = false;
    let timer: number | undefined;
    let delay = 2_000;
    let running = false;
    const schedule = (wait = 0) => {
      window.clearTimeout(timer);
      if (!disposed && navigator.onLine && !document.hidden) {
        timer = window.setTimeout(flush, wait);
      }
    };
    const flush = async () => {
      if (running || disposed || !navigator.onLine || document.hidden) { return; }
      running = true;
      try {
        const { writes, expired } = getSavedFavoriteWrites(userEmail);
        if (expired) { toastWarning('A pending favorite change expired. Please try again.'); }
        for (const [key, write] of writes) {
          if (disposed) { break; }
          if (activeFavoriteWrites.has(key)) { continue; }
          activeFavoriteWrites.add(key);
          try {
            await sendFavoriteWrite(userEmail, write);
            clearFavoriteWrite(key, write);
            const keyForRead = favoritesKey(userEmail);
            if (cache.get(unstable_serialize(keyForRead))?.data === undefined) {
              await mutate(keyForRead);
            } else {
              await mutate<string[]>(keyForRead, (ids?: string[]) =>
                ids && updateFavoriteIds(ids, write.mediaId, write.isFavorite),
              { revalidate: false });
            }
            delay = 2_000;
          } catch (error) {
            if (error instanceof FavoriteWriteRejected) {
              clearFavoriteWrite(key, write);
              toastWarning('A pending favorite change could not be saved.');
            } else {
              schedule(delay);
              delay = Math.min(delay * 2, 60_000);
              break;
            }
          } finally {
            activeFavoriteWrites.delete(key);
          }
        }
      } finally {
        running = false;
      }
    };
    const resume = () => schedule();
    const retry = () => schedule(delay);
    window.addEventListener('online', resume);
    window.addEventListener(FAVORITE_WRITE_DEFERRED, retry);
    document.addEventListener('visibilitychange', resume);
    resume();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      window.removeEventListener('online', resume);
      window.removeEventListener(FAVORITE_WRITE_DEFERRED, retry);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [cache, isUserSignedIn, mutate, userEmail]);
  return null;
}

export const usePersonalFavoriteIds = () => {
  const { isUserSignedIn, userEmail, favoritesPreloadEmail } = useAppMediaState();
  const account = isUserSignedIn ? userEmail : favoritesPreloadEmail;
  const favoriteIds = useSWR(
    account ? favoritesKey(account) : null,
    fetchPersonalFavoriteIds,
    { shouldRetryOnError: error => !(error instanceof FavoritesAccountUnavailable) },
  );
  return {
    // SWR tracks which getters a component reads. Spreading the response
    // subscribes every card to background validation and error updates.
    get data() { return isUserSignedIn ? favoriteIds.data : undefined; },
    get isLoading() { return favoriteIds.isLoading; },
    mutate: favoriteIds.mutate,
    isUserSignedIn: Boolean(isUserSignedIn),
    account: isUserSignedIn ? account : undefined,
  };
};

export default function usePersonalFavorite(mediaId?: string) {
  const [pending, setPending] = useState<{ key: string, value?: boolean }>();
  const { data, isUserSignedIn, account } = usePersonalFavoriteIds();
  const { cache, mutate } = useSWRConfig();
  const writeKey = account && mediaId ? favoriteWriteKey(account, mediaId) : undefined;
  const favoriteFromCache = hasPersonalFavorite(data, mediaId);

  const toggle = useCallback(async () => {
    if (!mediaId || !account || !writeKey || activeFavoriteWrites.has(writeKey)) { return; }
    const key = favoritesKey(account);
    activeFavoriteWrites.add(writeKey);
    setPending({ key: writeKey });
    let write: FavoriteWrite | undefined;
    let stored = false;
    try {
      // The initial list can still be loading when someone taps Add. An
      // idempotent add is safe for both a new and an already-saved favorite.
      const ids = cache.get(unstable_serialize(key))?.data as string[] | undefined;
      const requestedValue = !hasPersonalFavorite(ids, mediaId);
      setPending({ key: writeKey, value: requestedValue });
      const token = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
      write = { token, mediaId, isFavorite: requestedValue, createdAt: Date.now() };
      stored = storeFavoriteWrite(writeKey, write);
      await sendFavoriteWrite(account, write);
      clearFavoriteWrite(writeKey, write);
      if (cache.get(unstable_serialize(key))?.data === undefined) {
        await mutate(key);
      } else {
        await mutate<string[]>(key, (currentIds?: string[]) =>
          currentIds && updateFavoriteIds(currentIds, mediaId, requestedValue),
        { revalidate: false });
      }
    } catch (error) {
      if (stored && write && !(error instanceof FavoriteWriteRejected)) {
        window.dispatchEvent(new Event(FAVORITE_WRITE_DEFERRED));
        toastWarning('Favorite change pending. It will retry automatically.');
      } else {
        if (write) { clearFavoriteWrite(writeKey, write); }
        toastWarning('Could not confirm the favorite change. Please try again.');
      }
    } finally {
      activeFavoriteWrites.delete(writeKey);
      setPending(current => current?.key === writeKey ? undefined : current);
    }
  }, [account, cache, mediaId, mutate, writeKey]);

  return {
    isFavorite: pending?.key === writeKey ? pending?.value ?? favoriteFromCache : favoriteFromCache,
    isLoading: Boolean(pending && pending.key === writeKey),
    isReady: data !== undefined,
    isUserSignedIn,
    toggle,
  };
}

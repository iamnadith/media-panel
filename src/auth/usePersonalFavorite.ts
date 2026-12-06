'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import useSWR, { unstable_serialize, useSWRConfig } from 'swr';
import { useAppMediaState } from '@/app/AppState';
import { toastWarning } from '@/toast';
import {
  activeFavoriteWrites, clearFavoriteWrite, FAVORITE_WRITE_DEFERRED, FavoriteWriteRejected,
  dismissFavoriteWrite, favoriteWriteKey, getFavoriteWriteState,
  getSavedFavoriteWrites, isStoredFavoriteWrite, publishFavoriteWrite,
  sendFavoriteWrite, storeFavoriteWrite, subscribeToFavoriteWrite,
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
const noPendingFavorite = () => undefined;
const FAVORITE_RETRY_DELAY = 500;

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

async function confirmFavoriteWrite(
  { cache, mutate }: Pick<ReturnType<typeof useSWRConfig>, 'cache' | 'mutate'>,
  account: string,
  storageKey: string,
  write: FavoriteWrite,
) {
  clearFavoriteWrite(storageKey, write);
  const key = favoritesKey(account);
  if (cache.get(unstable_serialize(key))?.data === undefined) {
    // The write has committed. Keep its value visible while the initial
    // list loads, and release the control without waiting for that read.
    publishFavoriteWrite(storageKey, write, 'confirmed');
    void mutate(key).then(ids => {
      if (ids !== undefined) { dismissFavoriteWrite(storageKey, write); }
    }).catch(() => {});
    return;
  }
  await mutate<string[]>(key, (ids?: string[]) =>
    ids && updateFavoriteIds(ids, write.mediaId, write.isFavorite),
  { revalidate: false });
  dismissFavoriteWrite(storageKey, write);
}

export function FavoriteSaveRecovery() {
  const { isUserSignedIn, userEmail } = useAppMediaState();
  const { cache, mutate } = useSWRConfig();

  useEffect(() => {
    if (!isUserSignedIn || !userEmail) { return; }
    let disposed = false;
    let timer: number | undefined;
    let delay = FAVORITE_RETRY_DELAY;
    let running = false;
    let rerun = false;
    const schedule = (wait = 0) => {
      window.clearTimeout(timer);
      if (!disposed && navigator.onLine && !document.hidden) {
        timer = window.setTimeout(flush, wait);
      }
    };
    const flush = async () => {
      if (disposed || !navigator.onLine || document.hidden) { return; }
      if (running) {
        rerun = true;
        return;
      }
      running = true;
      try {
        const { writes, expired } = getSavedFavoriteWrites(userEmail);
        if (expired) { toastWarning('A pending favorite change expired. Please try again.'); }
        let shouldRetry = false;
        for (const [key, write] of writes) {
          if (disposed) { break; }
          if (activeFavoriteWrites.has(key) || !isStoredFavoriteWrite(key, write)) {
            continue;
          }
          activeFavoriteWrites.add(key);
          publishFavoriteWrite(key, write, 'sending');
          try {
            await sendFavoriteWrite(userEmail, write);
            await confirmFavoriteWrite({ cache, mutate }, userEmail, key, write);
          } catch (error) {
            if (error instanceof FavoriteWriteRejected) {
              clearFavoriteWrite(key, write);
              dismissFavoriteWrite(key, write);
              toastWarning('A pending favorite change could not be saved.');
            } else {
              publishFavoriteWrite(key, write, 'queued');
              shouldRetry = true;
            }
          } finally {
            activeFavoriteWrites.delete(key);
          }
        }
        if (shouldRetry) {
          schedule(delay);
          delay = Math.min(delay * 2, 60_000);
        } else {
          delay = FAVORITE_RETRY_DELAY;
        }
      } finally {
        running = false;
        if (rerun) {
          rerun = false;
          schedule();
        }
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
  const { data, isUserSignedIn, account } = usePersonalFavoriteIds();
  const { cache, mutate } = useSWRConfig();
  const writeKey = account && mediaId ? favoriteWriteKey(account, mediaId) : undefined;
  const subscribe = useCallback((listener: () => void) =>
    writeKey ? subscribeToFavoriteWrite(writeKey, listener) : () => {}, [writeKey]);
  const getSnapshot = useCallback(() => getFavoriteWriteState(writeKey), [writeKey]);
  const pending = useSyncExternalStore(subscribe, getSnapshot, noPendingFavorite);
  const favoriteFromCache = hasPersonalFavorite(data, mediaId);

  useEffect(() => {
    if (writeKey && pending?.status === 'confirmed' && data &&
        favoriteFromCache === pending.write.isFavorite) {
      dismissFavoriteWrite(writeKey, pending.write);
    }
  }, [data, favoriteFromCache, pending, writeKey]);

  const toggle = useCallback(async () => {
    if (!mediaId || !account || !writeKey || activeFavoriteWrites.has(writeKey)) { return; }
    const key = favoritesKey(account);
    activeFavoriteWrites.add(writeKey);
    let write: FavoriteWrite | undefined;
    let stored = false;
    try {
      // The initial list can still be loading when someone taps Add. An
      // idempotent add is safe for both a new and an already-saved favorite.
      const ids = cache.get(unstable_serialize(key))?.data as string[] | undefined;
      const requestedValue = !(getFavoriteWriteState(writeKey)?.write.isFavorite ??
        hasPersonalFavorite(ids, mediaId));
      const token = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
      write = { token, mediaId, isFavorite: requestedValue, createdAt: Date.now() };
      stored = storeFavoriteWrite(writeKey, write);
      publishFavoriteWrite(writeKey, write, 'sending');
      await sendFavoriteWrite(account, write);
      await confirmFavoriteWrite({ cache, mutate }, account, writeKey, write);
    } catch (error) {
      if (stored && write && !(error instanceof FavoriteWriteRejected)) {
        publishFavoriteWrite(writeKey, write, 'queued');
        window.dispatchEvent(new Event(FAVORITE_WRITE_DEFERRED));
        toastWarning('Favorite change pending. It will retry automatically.');
      } else {
        if (write) {
          clearFavoriteWrite(writeKey, write);
          dismissFavoriteWrite(writeKey, write);
        }
        toastWarning('Could not confirm the favorite change. Please try again.');
      }
    } finally {
      activeFavoriteWrites.delete(writeKey);
    }
  }, [account, cache, mediaId, mutate, writeKey]);

  return {
    isFavorite: pending?.write.isFavorite ?? favoriteFromCache,
    isLoading: pending?.status === 'sending',
    isReady: data !== undefined,
    isUserSignedIn,
    toggle,
  };
}

'use client';

const PREFIX = 'media-panel:favorite-write:';
const MAX_AGE_MS = 24 * 60 * 60 * 1_000;
export const FAVORITE_WRITE_DEFERRED = 'media-panel:favorite-write-deferred';
export const activeFavoriteWrites = new Set<string>();

export class FavoriteWriteRejected extends Error {}

export type FavoriteWrite = {
  token: string
  mediaId: string
  isFavorite: boolean
  createdAt: number
};

const accountPrefix = (account: string) => PREFIX + encodeURIComponent(account) + ':';
export const favoriteWriteKey = (account: string, mediaId: string) =>
  accountPrefix(account) + encodeURIComponent(mediaId);

const readWrite = (key: string): FavoriteWrite | undefined => {
  try {
    const write = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (typeof write?.token === 'string' && typeof write.mediaId === 'string' &&
      typeof write.isFavorite === 'boolean' && Number.isFinite(write.createdAt)) { return write; }
  } catch {}
};

export function storeFavoriteWrite(key: string, write: FavoriteWrite) {
  try {
    localStorage.setItem(key, JSON.stringify(write));
    return true;
  } catch { return false; }
}

export function clearFavoriteWrite(key: string, write: FavoriteWrite) {
  try {
    if (readWrite(key)?.token === write.token) { localStorage.removeItem(key); }
  } catch {}
}

export function getSavedFavoriteWrites(account: string) {
  const prefix = accountPrefix(account);
  const writes = new Map<string, FavoriteWrite>();
  let expired = 0;
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (!key?.startsWith(prefix)) { continue; }
      const write = readWrite(key);
      if (write && key === favoriteWriteKey(account, write.mediaId)) { writes.set(key, write); }
    }
  } catch {}
  for (const [key, write] of writes) {
    if (Date.now() - write.createdAt <= MAX_AGE_MS) { continue; }
    clearFavoriteWrite(key, write);
    writes.delete(key);
    expired++;
  }
  return { writes, expired };
}

export async function sendFavoriteWrite(account: string, write: FavoriteWrite) {
  const response = await fetch('/api/media/favorites', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-favorites-account': encodeURIComponent(account),
    },
    body: JSON.stringify({ mediaId: write.mediaId, isFavorite: write.isFavorite }),
    keepalive: true,
    signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(15_000) : undefined,
  });
  // An expired session can recover after signing in to the same account.
  if (response.status === 400 || response.status === 403) { throw new FavoriteWriteRejected(); }
  if (!response.ok) { throw new Error('Favorite write failed'); }
  const result = await response.json();
  if (result.isFavorite !== write.isFavorite) { throw new Error('Favorite write was not confirmed'); }
}

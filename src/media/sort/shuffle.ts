import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';
import { cache } from 'react';
import {
  getOrderedSortSelection, isShuffleSeed, MEDIA_SORT_COOKIE, PRESERVE_SHUFFLE_ON_RELOAD_COOKIE,
  SHUFFLE_RELOAD_REQUEST_COOKIE,
  SHUFFLE_ROTATED_ON_RELOAD_COOKIE, type SortBy,
} from '.';

export const SHUFFLE_SEED_COOKIE = 'media-shuffle-seed';
export const createShuffleSeed = () => randomBytes(16).toString('hex');
export const shuffleCookieOptions = (secure: boolean) => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure,
  path: '/',
});
const readSessionSeed = cache(async () => (await cookies()).get(SHUFFLE_SEED_COOKIE)?.value);
const createRequestShuffleSeed = cache(createShuffleSeed);

export const getShuffleSeed = async (sortBy: SortBy, seed?: unknown) => {
  if (sortBy !== 'shuffle') { return undefined; }
  const sessionSeed = await readSessionSeed();
  if (isShuffleSeed(sessionSeed)) { return sessionSeed; }
  return isShuffleSeed(seed) ? seed : createRequestShuffleSeed();
};

export const withShuffleSession = (request: NextRequest, response?: NextResponse) => {
  const unchanged = response ?? true;
  if (request.method !== 'GET' || request.nextUrl.pathname.startsWith('/api/')) { return unchanged; }
  const headers = request.headers;
  const isPrefetch = headers.has('next-router-prefetch') || headers.has('next-router-segment-prefetch') ||
    [headers.get('purpose'), headers.get('sec-purpose')].some(value => value?.includes('prefetch'));
  if (isPrefetch) { return unchanged; }
  const orderedSort = !response && getOrderedSortSelection(request.nextUrl.pathname);
  if (orderedSort) {
    const redirect = NextResponse.redirect(new URL(
      orderedSort.destination + request.nextUrl.search, request.nextUrl.origin,
    ));
    redirect.headers.set('Cache-Control', 'private, no-store');
    redirect.cookies.set(MEDIA_SORT_COOKIE, orderedSort.sortBy,
      shuffleCookieOptions(request.nextUrl.protocol === 'https:'));
    return redirect;
  }
  const destination = headers.get('sec-fetch-dest');
  const mode = headers.get('sec-fetch-mode');
  const isDocument = (!mode || mode === 'navigate') && (destination === 'document' ||
    (!destination && Boolean(headers.get('accept')?.includes('text/html'))));
  if (!isDocument || headers.get('rsc') === '1') {
    return unchanged;
  }

  const currentSeed = request.cookies.get(SHUFFLE_SEED_COOKIE)?.value;
  // Browser refresh revalidates the document. Next's router refresh and
  // prefetch only request the server component payload.
  const cacheDirectives = `${headers.get('cache-control') ?? ''},${headers.get('pragma') ?? ''}`
    .split(',').map(directive => directive.trim().toLowerCase());
  const explicitReload = request.cookies.get(SHUFFLE_RELOAD_REQUEST_COOKIE)?.value ===
    request.nextUrl.pathname + request.nextUrl.search;
  const isReload = explicitReload || cacheDirectives.includes('max-age=0') || cacheDirectives.includes('no-cache');
  const isRecovery = request.cookies.get(PRESERVE_SHUFFLE_ON_RELOAD_COOKIE)?.value === '1';
  const shouldRotate = isReload && !isRecovery;
  const hasSeed = isShuffleSeed(currentSeed);
  if (hasSeed && !shouldRotate) { return unchanged; }

  const nextResponse = response ?? NextResponse.next();
  const linkedSeed = request.nextUrl.searchParams.get('shuffle');
  const seed = !shouldRotate && isShuffleSeed(linkedSeed) ? linkedSeed : createShuffleSeed();
  const options = shuffleCookieOptions(request.nextUrl.protocol === 'https:');
  nextResponse.cookies.set(SHUFFLE_SEED_COOKIE, seed, options);
  if (shouldRotate) {
    if (explicitReload) {
      nextResponse.cookies.set(SHUFFLE_RELOAD_REQUEST_COOKIE, '', {
        ...options, httpOnly: false, maxAge: 0,
      });
    }
    nextResponse.cookies.set(SHUFFLE_ROTATED_ON_RELOAD_COOKIE, '1', {
      ...options, httpOnly: false, maxAge: 60,
    });
  }
  return nextResponse;
};

import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';
import { cache } from 'react';
import { isShuffleSeed, PRESERVE_SHUFFLE_ON_RELOAD_COOKIE, type SortBy } from '.';

const SHUFFLE_SEED_COOKIE = 'media-shuffle-seed';
const createShuffleSeed = () => randomBytes(16).toString('hex');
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
  const destination = headers.get('sec-fetch-dest');
  const mode = headers.get('sec-fetch-mode');
  const isDocument = (!mode || mode === 'navigate') && (destination === 'document' ||
    (!destination && Boolean(headers.get('accept')?.includes('text/html'))));
  if (!isDocument || headers.get('rsc') === '1' || headers.has('next-router-prefetch') ||
      [headers.get('purpose'), headers.get('sec-purpose')].some(value => value?.includes('prefetch'))) {
    return unchanged;
  }

  const currentSeed = request.cookies.get(SHUFFLE_SEED_COOKIE)?.value;
  // Browser refresh revalidates the document. Next's router refresh and
  // prefetch only request the server component payload.
  const cacheDirectives = `${headers.get('cache-control') ?? ''},${headers.get('pragma') ?? ''}`
    .split(',').map(directive => directive.trim().toLowerCase());
  const isReload = cacheDirectives.includes('max-age=0') || cacheDirectives.includes('no-cache');
  const isRecovery = request.cookies.get(PRESERVE_SHUFFLE_ON_RELOAD_COOKIE)?.value === '1';
  const shouldRotate = isReload && !isRecovery;
  const hasSeed = isShuffleSeed(currentSeed);
  if (hasSeed && !shouldRotate && !isRecovery) { return unchanged; }

  const nextResponse = response ?? NextResponse.next();
  if (isRecovery) { nextResponse.cookies.delete(PRESERVE_SHUFFLE_ON_RELOAD_COOKIE); }
  if (shouldRotate || !hasSeed) {
    const linkedSeed = request.nextUrl.searchParams.get('shuffle');
    const seed = !shouldRotate && isShuffleSeed(linkedSeed) ? linkedSeed : createShuffleSeed();
    nextResponse.cookies.set(SHUFFLE_SEED_COOKIE, seed, {
      httpOnly: true,
      sameSite: 'lax',
      secure: request.nextUrl.protocol === 'https:',
      path: '/',
    });
  }
  return nextResponse;
};

jest.mock('../src/app/path', () => ({
  doesPathOfferSort: (pathname: string) =>
    pathname === '/' ||
    pathname.startsWith('/grid') ||
    pathname.startsWith('/full'),
  PARAM_SORT_ORDER_ASCENDING: 'ascending',
  PARAM_SORT_ORDER_DESCENDING: 'descending',
  PARAM_SORT_TYPE_COLOR: 'chromatic',
  PARAM_SORT_TYPE_SHUFFLE: 'shuffle',
  PARAM_SORT_TYPE_TAKEN_AT: 'taken-at',
  PARAM_SORT_TYPE_UPLOADED_AT: 'uploaded-at',
  PATH_FULL_INFERRED: '/full',
  PATH_GRID_INFERRED: '/',
}));

jest.mock('../src/app/config', () => ({
  GRID_HOMEPAGE_ENABLED: true,
  USER_DEFAULT_SORT_BY: 'takenAt',
  USER_DEFAULT_SORT_WITH_PRIORITY: false,
}));

import {
  getFeedSortByFromPath,
  getPathForSortBy,
  getSortStateFromPath,
  hasExplicitMediaSort,
} from '../src/media/sort/path';
import {
  isShuffleSeed, PRESERVE_SHUFFLE_ON_RELOAD_COOKIE, SHUFFLE_RELOAD_REQUEST_COOKIE,
  SHUFFLE_ROTATED_ON_RELOAD_COOKIE,
} from '../src/media/sort';
import { getShuffleOwner, getShuffleSeed, SHUFFLE_OWNER_COOKIE, withShuffleSession } from '../src/media/sort/shuffle';
import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';

jest.mock('next/headers', () => ({ cookies: jest.fn(async () => ({ get: jest.fn() })) }));
jest.mock('next/server', () => ({
  after: jest.fn(),
  NextResponse: {
    next: () => ({ cookies: { set: jest.fn(), delete: jest.fn() } }),
    redirect: (url: URL) => ({
      headers: new Headers({ location: url.href }), cookies: { set: jest.fn() },
    }),
  },
}));

describe('media sort paths', () => {
  it('distinguishes bare preference routes from explicit sort routes', () => {
    expect(hasExplicitMediaSort('/grid')).toBe(false);
    expect(hasExplicitMediaSort('/full')).toBe(false);
    expect(hasExplicitMediaSort('/grid/taken-at/descending')).toBe(true);
    expect(hasExplicitMediaSort('/full/uploaded-at/ascending')).toBe(true);
    expect(hasExplicitMediaSort('/grid/shuffle')).toBe(true);
    expect(hasExplicitMediaSort('/full/shuffle')).toBe(true);
    expect(hasExplicitMediaSort('/tag/example/media-id')).toBe(false);
  });

  it('uses the rendered order for bare feed switches and sort controls', () => {
    const state = getSortStateFromPath('/grid', { sort: {} } as any, 'createdAtAsc');
    expect(state).toMatchObject({
      sortBy: 'createdAtAsc', isAscending: true, isUploadedAt: true,
      pathGrid: '/grid', pathFull: '/full', pathSortToggle: '/grid/uploaded-at/descending',
    });
  });

  it('keeps all four date sort choices explicit for account persistence', () => {
    expect(getPathForSortBy('/grid', 'createdAt', {
      select: 'true', tag: ['some value', 'other'],
    })).toBe('/grid/uploaded-at/descending?select=true&tag=some+value&tag=other');
    expect(getPathForSortBy('/grid', 'takenAt')).toBe(
      '/grid/taken-at/descending',
    );
    expect(getPathForSortBy('/grid', 'takenAtAsc')).toBe(
      '/grid/taken-at/ascending',
    );
    expect(getPathForSortBy('/full', 'createdAt')).toBe(
      '/full/uploaded-at/descending',
    );
    expect(getPathForSortBy('/full', 'createdAtAsc')).toBe(
      '/full/uploaded-at/ascending',
    );
  });

  it('keeps the selected order across grid, full, and detail links', () => {
    expect(getFeedSortByFromPath('/grid/uploaded-at/ascending'))
      .toBe('createdAtAsc');
    expect(getFeedSortByFromPath('/full/uploaded-at/ascending'))
      .toBe('createdAtAsc');
    expect(getFeedSortByFromPath('/tag/example/media-id')).toBeUndefined();

    const state = getSortStateFromPath('/grid/uploaded-at/ascending', {
      sort: { newestFirst: 'Newest', oldestFirst: 'Oldest' },
    } as any);
    expect(state.pathFull).toBe('/full');
    expect(state.pathGrid).toBe('/grid');
    expect(getSortStateFromPath('/media-id', { sort: {} } as any, 'createdAtAsc').pathGrid)
      .toBe('/grid/uploaded-at/ascending');
  });

  it('keeps Shuffle selected when switching views and gives date controls an exit', () => {
    const path = getPathForSortBy('/grid', 'shuffle');
    expect(path).toBe('/grid/shuffle');
    const state = getSortStateFromPath(path, { sort: {} } as any);
    expect(state.isShuffle).toBe(true);
    expect(state.pathFull).toBe('/full/shuffle');
    expect(state.pathAscending).toBe('/grid/taken-at/ascending');
    expect(getSortStateFromPath('/media-id', { sort: {} } as any, 'shuffle').pathGrid)
      .toBe('/grid/shuffle');
    expect(getSortStateFromPath('/search', { sort: {} } as any).pathFull).toBe('/full');
  });

  it('generates a fresh seed and preserves a valid navigation seed', async () => {
    const seed = await getShuffleSeed('shuffle');
    const nextSeed = await getShuffleSeed('shuffle');
    expect(isShuffleSeed(seed)).toBe(true);
    expect(isShuffleSeed(nextSeed)).toBe(true);
    expect(nextSeed).not.toBe(seed);
    await expect(getShuffleSeed('shuffle', seed)).resolves.toBe(seed);
    await expect(getShuffleSeed('createdAt', seed)).resolves.toBeUndefined();
    expect(isShuffleSeed(seed + '\n')).toBe(false);
  });
});

describe('shuffle session', () => {
  const seed = '1234567890abcdef'.repeat(2);
  const makeRequest = (path: string, headers: HeadersInit,
    sessionSeed?: string, recovery = false, ticket?: string, owner?: string) => ({
    nextUrl: new URL(path, 'https://media.example'),
    method: 'GET',
    headers: new Headers(headers),
    cookies: {
      get: (name: string) => {
        if (name === PRESERVE_SHUFFLE_ON_RELOAD_COOKIE) { return recovery ? { value: '1' } : undefined; }
        if (name === SHUFFLE_RELOAD_REQUEST_COOKIE) { return ticket ? { value: ticket } : undefined; }
        if (name === SHUFFLE_OWNER_COOKIE) { return owner ? { value: owner } : undefined; }
        return name === 'media-shuffle-seed' && sessionSeed ? { value: sessionSeed } : undefined;
      },
    },
  }) as unknown as NextRequest;

  it('redirects an ordered bookmark and keeps the chosen order in the browser', () => {
    const path = '/full/uploaded-at/ascending?query=sample';
    const response = withShuffleSession(makeRequest(path, { 'sec-fetch-dest': 'document' }));
    if (response === true) { throw new Error('Expected a clean feed redirect'); }
    expect(response.headers.get('location')).toBe('https://media.example/full?query=sample');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.cookies.set).toHaveBeenCalledWith('media-sort', 'createdAtAsc',
      expect.objectContaining({ secure: true, httpOnly: true }));
    expect(withShuffleSession(makeRequest(path, { 'next-router-prefetch': '1', rsc: '1' })))
      .toBe(true);
  });

  it('initializes a seed once and keeps it on route transitions and router refresh', async () => {
    const firstResponse = withShuffleSession(makeRequest('/grid/shuffle', {
      'sec-fetch-dest': 'document',
    }));
    expect(firstResponse).not.toBe(true);
    if (firstResponse === true) { throw new Error('Expected a session cookie'); }
    expect(firstResponse.cookies.set).toHaveBeenCalledWith(
      'media-shuffle-seed', expect.stringMatching(/^[a-f0-9]{32}$/),
      expect.objectContaining({ httpOnly: true, secure: true, path: '/' }),
    );

    for (const path of ['/full/shuffle', '/search?q=media', '/album/example',
      '/media-id', '/grid/shuffle']) {
      // Next strips the RSC headers in Proxy, but the request is still a fetch.
      expect(withShuffleSession(makeRequest(path, { 'sec-fetch-dest': 'empty', 'cache-control': 'no-cache' }, seed)))
        .toBe(true);
      expect(withShuffleSession(makeRequest(path, { 'sec-fetch-dest': 'document' }, seed)))
        .toBe(true);
    }

    const store = await cookies();
    jest.mocked(store.get).mockReturnValue({ name: 'media-shuffle-seed', value: seed });
    jest.mocked(cookies).mockResolvedValueOnce(store).mockResolvedValueOnce(store);
    await expect(getShuffleSeed('shuffle', 'fedcba9876543210'.repeat(2))).resolves.toBe(seed);
    await expect(getShuffleSeed('shuffle')).resolves.toBe(seed);
  });

  it.each([
    ['sec-fetch-mode', 'cors'],
    ['next-router-prefetch', '1'],
    ['rsc', '1'],
  ])('ignores background revalidation with %s', (name, value) => {
    expect(withShuffleSession(makeRequest('/full/shuffle', {
      [name]: value,
      accept: 'text/html',
      'cache-control': 'no-cache',
    }, seed))).toBe(true);
  });

  it.each(['max-age=0', 'no-cache'])('rotates the seed on a document reload with %s', directive => {
    const headers = {
      'sec-fetch-dest': 'document',
      'sec-fetch-mode': 'navigate',
      'cache-control': directive,
    };
    const path = `/media-id?sort=shuffle&shuffle=${seed}`;
    const response = withShuffleSession(makeRequest(path, headers, seed));
    if (response === true) { throw new Error('Expected the reload to rotate the seed'); }
    const [, newSeed] = jest.mocked(response.cookies.set).mock.calls[0];
    expect(isShuffleSeed(newSeed)).toBe(true);
    expect(newSeed).not.toBe(seed);
    expect(response.cookies.set).toHaveBeenCalledWith(
      SHUFFLE_ROTATED_ON_RELOAD_COOKIE, '1', expect.objectContaining({ httpOnly: false }),
    );
    expect(withShuffleSession(makeRequest(path, { ...headers, 'sec-purpose': 'prefetch' }, seed)))
      .toBe(true);
    expect(withShuffleSession(makeRequest('/full/shuffle', {
      'sec-fetch-dest': 'document',
      'sec-fetch-mode': 'navigate',
    }, newSeed))).toBe(true);
  });

  it('preserves the automatic page recovery marker for the browser check', () => {
    const response = withShuffleSession(makeRequest('/grid/shuffle', {
      'sec-fetch-dest': 'document', 'cache-control': 'max-age=0',
    }, seed, true));
    expect(response).toBe(true);
  });

  it('gives a different signed-in account its own seed, including when opening a shared link', () => {
    const request = makeRequest(`/grid/shuffle?shuffle=${seed}`, { 'sec-fetch-dest': 'document' },
      seed, false, undefined, getShuffleOwner('previous-user'));
    expect(withShuffleSession(request, undefined, 'previous-user')).toBe(true);
    const response = withShuffleSession(request, undefined, 'next-user');
    if (response === true) { throw new Error('Expected a new account seed'); }
    expect(response.cookies.set).toHaveBeenCalledWith('media-shuffle-seed',
      expect.not.stringMatching(seed), expect.any(Object));
    expect(response.cookies.set).toHaveBeenCalledWith(SHUFFLE_OWNER_COOKIE,
      getShuffleOwner('next-user'), expect.any(Object));
  });

  it('serves a fresh order for the early reload request only on its matching document URL', () => {
    const path = '/grid/shuffle?query=a+b';
    const headers = { 'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate' };
    const response = withShuffleSession(makeRequest(path, headers, seed, false, path));
    if (response === true) { throw new Error('Expected a new seed for the matching document'); }
    expect(response.cookies.set).toHaveBeenCalledWith(
      'media-shuffle-seed', expect.not.stringMatching(seed), expect.objectContaining({ httpOnly: true }),
    );
    expect(response.cookies.set).toHaveBeenCalledWith(
      SHUFFLE_RELOAD_REQUEST_COOKIE, '', expect.objectContaining({ maxAge: 0 }),
    );
    expect(withShuffleSession(makeRequest('/full/shuffle', headers, seed, false, path))).toBe(true);
    expect(withShuffleSession(makeRequest(path, { ...headers, rsc: '1' }, seed, false, path))).toBe(true);
  });
});

import { GET } from '../app/api/media/grid-page/route';
import { type NextRequest } from 'next/server';
import { gunzipSync } from 'node:zlib';
import { getGridMetadataPageCached, getMediaPageCached } from '@/media/cache';

jest.mock('next/server', () => ({
  NextResponse: { json: (body: unknown, init: ResponseInit) => new Response(JSON.stringify(body), init) },
}));
jest.mock('../src/media/cache', () => ({
  getGridMetadataPageCached: jest.fn(async () => ({ photos: [], hasMore: false })),
  getMediaPageCached: jest.fn(async () => ({ photos: [], hasMore: false })),
}));
jest.mock('../src/media', () => ({ GRID_METADATA_PAGE_SIZE: 864 }));

function request(view: string, limit: number, encoding = 'identity') {
  const url = new URL('https://media.test/api/media/grid-page');
  url.search = new URLSearchParams({ view, page: JSON.stringify({
    offset: 24, limit, sortBy: 'takenAt', hidden: 'include', excludeFromFeeds: false,
  }) }).toString();
  return { nextUrl: url, headers: new Headers({ 'Accept-Encoding': encoding }) } as NextRequest;
}

it('serves Full cards with the regular feed visibility rules and bounded batches', async () => {
  const response = await GET(request('full', 2));
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  expect(getMediaPageCached).toHaveBeenCalledWith(expect.objectContaining({
    offset: 24, limit: 2, sortBy: 'takenAt', hidden: 'exclude', excludeFromFeeds: true,
  }));
  expect((await GET(request('full', 864))).status).toBe(400);
  expect(getMediaPageCached).toHaveBeenCalledTimes(1);
});

it('keeps the grid projection and rejects unknown views', async () => {
  expect((await GET(request('grid', 864))).status).toBe(200);
  expect((await GET(request('other', 2))).status).toBe(400);
  expect(getGridMetadataPageCached).toHaveBeenCalledWith(expect.objectContaining({ limit: 864, hidden: 'exclude' }));
});

it.each([
  ['br, gzip', 'gzip'],
  ['br, *;q=0.5', 'gzip'],
  ['gzip;q=0, *;q=1', null],
  ['identity', null],
])('serves the same page for Accept-Encoding %s', async (encoding, expectedEncoding) => {
  const page = { photos: [{ id: 'media', title: 'Large payload '.repeat(500) }], hasMore: true };
  jest.mocked(getGridMetadataPageCached).mockResolvedValueOnce(page as Awaited<ReturnType<typeof getGridMetadataPageCached>>);
  const response = await GET(request('grid', 864, encoding));

  expect(response.headers.get('Content-Encoding')).toBe(expectedEncoding);
  expect(response.headers.get('Vary')).toBe('Accept-Encoding');
  const bytes = Buffer.from(await response.arrayBuffer());
  const json = expectedEncoding ? gunzipSync(bytes).toString() : bytes.toString();
  expect(JSON.parse(json)).toEqual(page);
});

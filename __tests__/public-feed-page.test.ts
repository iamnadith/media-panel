import { GET } from '../app/api/media/grid-page/route';
import { type NextRequest } from 'next/server';
import { getGridMetadataPageCached, getMediaPageCached } from '@/media/cache';

jest.mock('next/server', () => ({
  NextResponse: { json: (body: unknown, init: ResponseInit) => new Response(JSON.stringify(body), init) },
}));
jest.mock('../src/media/cache', () => ({
  getGridMetadataPageCached: jest.fn(async () => ({ photos: [], hasMore: false })),
  getMediaPageCached: jest.fn(async () => ({ photos: [], hasMore: false })),
}));
jest.mock('../src/media', () => ({ GRID_METADATA_PAGE_SIZE: 864 }));

function request(view: string, limit: number) {
  const url = new URL('https://media.test/api/media/grid-page');
  url.search = new URLSearchParams({ view, page: JSON.stringify({
    offset: 24, limit, sortBy: 'takenAt', hidden: 'include', excludeFromFeeds: false,
  }) }).toString();
  return { nextUrl: url } as NextRequest;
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

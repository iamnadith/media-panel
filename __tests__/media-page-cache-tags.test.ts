import { unstable_cache } from 'next/cache';
import {
  getGridMetadataPageCached, getMediaPageCached, KEY_MEDIA, revalidateMediaKey,
} from '@/media/cache';
import { getGridMetadataPage, type MediaPage } from '@/media/query';

jest.mock('next/cache', () => ({
  unstable_cache: jest.fn(read => read),
  revalidateTag: jest.fn(),
}));
jest.mock('../src/media/query', () => ({
  getMediaPage: async () => ({ photos: [], hasMore: true }),
  getGridMetadataPage: jest.fn(),
}));
jest.mock('../src/media', () => ({
  parseCachedMediaItemsDates: (items: unknown[]) => items,
}));
jest.mock('../src/camera', () => ({}));
jest.mock('../src/lens', () => ({}));
jest.mock('../src/app/path', () => ({}));
jest.mock('../src/app/config', () => ({}));

it('keys pages by their exclusions without sending the ID list as a cache tag', async () => {
  const cache = jest.mocked(unstable_cache);
  cache.mockClear();
  const excludeIds = Array.from({ length: 48 }, (_, index) =>
    String(index).padStart(12, '0'));
  const query = 'x'.repeat(300);

  await getMediaPageCached({ limit: 36, excludeIds, query });
  await getMediaPageCached({ limit: 36, excludeIds: excludeIds.slice(1), query });

  const [, firstKey, options] = cache.mock.calls[0];
  expect(firstKey).toContain(`excludeIds-${excludeIds.join(',')}`);
  expect(firstKey).not.toEqual(cache.mock.calls[1][1]);
  expect(options?.tags).toContain(KEY_MEDIA);
  expect(options?.tags?.some(tag => tag.startsWith('excludeIds-'))).toBe(false);
  expect(options?.tags?.every(tag => tag.length <= 256)).toBe(true);
});

it('shares only identical in-flight grid reads and starts fresh after invalidation', async () => {
  const query = jest.mocked(getGridMetadataPage);
  const options = { limit: 864, offset: 288, excludeIds: ['start'] };
  const page: MediaPage = { photos: [], hasMore: true };
  let finish!: (value: MediaPage) => void;
  let finishFresh!: (value: MediaPage) => void;
  query
    .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(page)
    .mockReturnValueOnce(new Promise(resolve => { finishFresh = resolve; }))
    .mockResolvedValueOnce(page);

  const first = getGridMetadataPageCached(options);
  const concurrent = getGridMetadataPageCached({ ...options });
  const different = getGridMetadataPageCached({ ...options, excludeIds: ['other'] });
  expect(query).toHaveBeenCalledTimes(2);

  revalidateMediaKey(true);
  const fresh = getGridMetadataPageCached(options);
  expect(query).toHaveBeenCalledTimes(3);
  finish(page);
  await expect(Promise.all([first, concurrent, different])).resolves.toEqual([page, page, page]);
  const alsoFresh = getGridMetadataPageCached(options);
  expect(query).toHaveBeenCalledTimes(3);
  finishFresh(page);
  await expect(Promise.all([fresh, alsoFresh])).resolves.toEqual([page, page]);
  await expect(getGridMetadataPageCached(options)).resolves.toEqual(page);
  expect(query).toHaveBeenCalledTimes(4);
});

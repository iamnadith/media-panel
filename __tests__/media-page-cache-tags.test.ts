import { unstable_cache } from 'next/cache';
import {
  getGridMediaPageCached, getGridMetadataPageCached, getMediaDetailPrimary, getMediaNearIdCached, getMediaPageCached,
  KEY_MEDIA, revalidateMediaKey,
} from '@/media/cache';
import { parseCachedMediaItemsDates, type Media } from '@/media';
import { getGridMetadataPage, getMedia, getMediaNearId, getMediaPage, type MediaPage } from '@/media/query';

jest.mock('next/cache', () => ({
  unstable_cache: jest.fn(read => read),
  revalidateTag: jest.fn(),
}));
jest.mock('../src/media/query', () => ({
  getMedia: jest.fn(),
  getMediaPage: jest.fn(async () => ({ photos: [], hasMore: true })),
  getGridMetadataPage: jest.fn(),
  getMediaNearId: jest.fn(),
}));
jest.mock('../src/media', () => ({
  parseCachedMediaDates: (item: unknown) => item,
  parseCachedMediaItemsDates: jest.fn((items: unknown[]) => items),
  RELATED_GRID_MEDIA_TO_SHOW: 12,
}));
jest.mock('../src/camera', () => ({}));
jest.mock('../src/lens', () => ({}));
jest.mock('../src/app/path', () => ({}));
jest.mock('../src/app/config', () => ({ BLUR_ENABLED: true }));
const mockLoadPlaceholderEncoder = jest.fn();
jest.mock('../src/media/grid-video-placeholders', () => {
  mockLoadPlaceholderEncoder();
  return { compactGridVideoPlaceholders: async (photos: Media[]) => photos };
});

it('shares overlapping primary reads by item and visibility and reads again after invalidation', async () => {
  const load = jest.mocked(getMedia as (id: string, includeHidden: boolean) => Promise<Media | undefined>);
  const original = { id: 'selected', title: 'Original' } as Media;
  const updated = { ...original, title: 'Updated' };
  let finishOriginal!: (value: Media) => void;
  let finishUpdated!: (value: Media) => void;
  load.mockReset()
    .mockReturnValueOnce(new Promise(resolve => { finishOriginal = resolve; }))
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce(undefined)
    .mockReturnValueOnce(new Promise(resolve => { finishUpdated = resolve; }))
    .mockResolvedValueOnce(updated);

  const first = getMediaDetailPrimary(original.id);
  expect(getMediaDetailPrimary(original.id)).toBe(first);
  await expect(getMediaDetailPrimary(original.id, true)).resolves.toBeUndefined();
  await expect(getMediaDetailPrimary('another')).resolves.toBeUndefined();
  expect(load.mock.calls).toEqual([[original.id, false], [original.id, true], ['another', false]]);

  revalidateMediaKey(true);
  const fresh = getMediaDetailPrimary(original.id);
  finishOriginal(original);
  await expect(first).resolves.toBe(original);
  expect(getMediaDetailPrimary(original.id)).toBe(fresh);
  finishUpdated(updated);
  await expect(fresh).resolves.toBe(updated);
  await expect(getMediaDetailPrimary(original.id)).resolves.toBe(updated);
  expect(load).toHaveBeenCalledTimes(5);
});

it('allows a fresh primary read after a database error', async () => {
  const load = jest.mocked(getMedia as (id: string) => Promise<Media | undefined>);
  const media = { id: 'retry' } as Media;
  load.mockReset().mockRejectedValueOnce(new Error('Database unavailable')).mockResolvedValueOnce(media);

  await expect(getMediaDetailPrimary(media.id)).rejects.toThrow('Database unavailable');
  await expect(getMediaDetailPrimary(media.id)).resolves.toBe(media);
});

it('loads the related card window without importing the encoder for small placeholders', async () => {
  const primary = { id: 'primary' } as Media;
  const next = {
    id: 'next', mediaType: 'video', posterUrl: '/next.jpg',
    blurData: 'data:image/webp;base64,AA==',
  } as Media;
  jest.mocked(getMediaNearId).mockResolvedValueOnce({
    photos: [primary, next], indexNumber: 1,
  });

  await expect(getMediaNearIdCached(primary.id, {})).resolves.toMatchObject({
    photo: primary, photosGrid: [next],
  });
  expect(mockLoadPlaceholderEncoder).not.toHaveBeenCalled();
});

it('shares a pending related read only for the same item, options and projection', async () => {
  const photo = { id: 'same-detail' } as Media;
  const nearby = { photos: [photo], indexNumber: 1 };
  const loader = jest.mocked(getMediaNearId);
  let finish!: (value: typeof nearby) => void;
  loader.mockReset()
    .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
    .mockResolvedValue(nearby);

  const first = getMediaNearIdCached(photo.id, {});
  const duplicate = getMediaNearIdCached(photo.id, {});
  const cards = getMediaNearIdCached(photo.id, {}, undefined, 'cards');
  const sorted = getMediaNearIdCached(photo.id, { sortBy: 'takenAtAsc' });
  expect(loader).toHaveBeenCalledTimes(3);

  revalidateMediaKey(true);
  const fresh = getMediaNearIdCached(photo.id, {});
  expect(loader).toHaveBeenCalledTimes(4);
  finish(nearby);
  await expect(Promise.all([first, duplicate, cards, sorted, fresh])).resolves.toHaveLength(5);
});

it('reuses public Shuffle neighbors within the same order until expiry or a catalog update', async () => {
  const loader = jest.mocked(getMediaNearId);
  const photo = { id: 'recent-detail' } as Media;
  const options = { sortBy: 'shuffle' as const, shuffleSeed: 'a'.repeat(32) };
  const time = jest.spyOn(Date, 'now').mockReturnValue(0);
  const readCards = (overrides = {}) =>
    getMediaNearIdCached(photo.id, { ...options, ...overrides }, undefined, 'cards');
  loader.mockReset().mockResolvedValue({ photos: [photo], indexNumber: 1 });
  revalidateMediaKey(true);
  try {
    await readCards();
    await expect(readCards()).resolves.toMatchObject({ photo });
    expect(loader).toHaveBeenCalledTimes(1);

    await readCards({ shuffleSeed: 'b'.repeat(32) });
    await readCards({ query: 'search results' });
    await readCards({ hidden: 'include' });
    await readCards({ hidden: 'include' });
    expect(loader).toHaveBeenCalledTimes(5);

    time.mockReturnValue(15_000);
    await readCards();
    expect(loader).toHaveBeenCalledTimes(6);
    revalidateMediaKey(true);
    await readCards();
    expect(loader).toHaveBeenCalledTimes(7);
  } finally {
    time.mockRestore();
    revalidateMediaKey(true);
  }
});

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

it('shares overlapping Full reads for the same Shuffle order and retries failed reads', async () => {
  const read = jest.mocked(getMediaPage);
  const options = { limit: 24, sortBy: 'shuffle' as const, shuffleSeed: 'a'.repeat(32) };
  const page = { photos: [], hasMore: true };
  let reject!: (error: Error) => void;
  read.mockClear().mockReturnValueOnce(new Promise((_resolve, fail) => { reject = fail; }));
  const prefetched = getMediaPageCached(options);
  expect(getMediaPageCached({ ...options })).toBe(prefetched);
  await expect(getMediaPageCached({ ...options, shuffleSeed: 'b'.repeat(32) })).resolves.toEqual(page);
  expect(read).toHaveBeenCalledTimes(2);
  reject(new Error('Read interrupted'));
  await expect(prefetched).rejects.toThrow('Read interrupted');
  await expect(getMediaPageCached(options)).resolves.toEqual(page);
  expect(read).toHaveBeenCalledTimes(3);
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

it('keeps cached Grid dates ready for JSON without restoring Date objects on the server', async () => {
  const date = '2026-12-01T10:00:00.000Z';
  const cached = { photos: [{ id: 'cached-card', takenAt: date }], hasMore: false };
  const parseDates = jest.mocked(parseCachedMediaItemsDates);
  parseDates.mockClear();
  jest.mocked(unstable_cache).mockImplementationOnce((() => async () => cached) as
    typeof unstable_cache);

  const page = await getGridMetadataPageCached({ limit: 24, sortBy: 'createdAt' });
  expect(JSON.stringify(page)).toBe(JSON.stringify(cached));
  expect(parseDates).not.toHaveBeenCalled();
});

it('shares cold grid reads and keeps the first-page projection separate', async () => {
  const query = jest.mocked(getGridMetadataPage);
  const options = { limit: 24 };
  const initial = { photos: [{ id: 'initial' } as Media], hasMore: true };
  const background = { photos: [{ id: 'background' } as Media], hasMore: false };
  let finishInitial!: (page: MediaPage) => void;
  let finishBackground!: (page: MediaPage) => void;
  query.mockReset()
    .mockReturnValueOnce(new Promise(resolve => { finishInitial = resolve; }))
    .mockReturnValueOnce(new Promise(resolve => { finishBackground = resolve; }))
    .mockResolvedValue(initial);

  const first = getGridMediaPageCached(options);
  const concurrentFirst = getGridMediaPageCached({ ...options });
  const append = getGridMetadataPageCached(options);
  const concurrentAppend = getGridMetadataPageCached({ ...options });
  try {
    expect(query.mock.calls).toEqual([[options, 'initial'], [options]]);

    revalidateMediaKey(true);
    await expect(getGridMediaPageCached(options)).resolves.toEqual(initial);
    expect(query).toHaveBeenCalledTimes(3);
  } finally {
    finishInitial(initial);
    finishBackground(background);
  }
  await expect(Promise.all([first, concurrentFirst, append, concurrentAppend]))
    .resolves.toEqual([initial, initial, background, background]);
});

it('returns the first Shuffle page through the bounded card read without encoding placeholders', async () => {
  const query = jest.mocked(getGridMetadataPage);
  const options = { limit: 48, sortBy: 'shuffle' as const, shuffleSeed: '1234567890abcdef'.repeat(2) };
  const page = {
    photos: [{
      id: 'shuffled-video', mediaType: 'video', posterUrl: '/poster.webp',
      blurData: `data:image/webp;base64,${'A'.repeat(6000)}`,
    } as Media],
    hasMore: true,
    shuffleAfterId: 'shuffled-video',
  };
  query.mockReset().mockResolvedValue(page);
  mockLoadPlaceholderEncoder.mockClear();

  const first = getGridMediaPageCached(options);
  expect(getGridMediaPageCached({ ...options })).toBe(first);
  await expect(first).resolves.toEqual(page);
  expect(query.mock.calls).toEqual([[options]]);
  expect(mockLoadPlaceholderEncoder).not.toHaveBeenCalled();
});

it('reuses a recently fetched Shuffle page only for the same seed and cursor', async () => {
  const load = jest.mocked(getGridMetadataPage);
  const options = { limit: 864, sortBy: 'shuffle' as const, shuffleSeed: 'c'.repeat(32), shuffleAfterId: 'anchor' };
  const page = { photos: [{ id: 'recent-shuffle' } as Media], hasMore: false };
  const time = jest.spyOn(Date, 'now').mockReturnValue(0);
  revalidateMediaKey(true);
  load.mockReset().mockResolvedValue(page);
  try {
    await getGridMetadataPageCached(options);
    await expect(getGridMetadataPageCached({ ...options })).resolves.toBe(page);
    expect(load).toHaveBeenCalledTimes(1);

    await getGridMetadataPageCached({ ...options, shuffleSeed: 'd'.repeat(32) });
    await getGridMetadataPageCached({ ...options, shuffleAfterId: 'another-anchor' });
    expect(load).toHaveBeenCalledTimes(3);

    time.mockReturnValue(30_000);
    await getGridMetadataPageCached(options);
    expect(load).toHaveBeenCalledTimes(4);
  } finally {
    time.mockRestore();
    revalidateMediaKey(true);
  }
});

it('keeps a Shuffle read started before catalog invalidation from replacing a fresh page', async () => {
  const load = jest.mocked(getGridMetadataPage);
  const options = { limit: 48, sortBy: 'shuffle' as const, shuffleSeed: 'e'.repeat(32) };
  const fresh = { photos: [{ id: 'fresh-shuffle' } as Media], hasMore: false };
  let finishOld!: (value: MediaPage) => void;
  load.mockReset()
    .mockReturnValueOnce(new Promise(resolve => { finishOld = resolve; }))
    .mockResolvedValueOnce(fresh);
  revalidateMediaKey(true);

  const pending = getGridMetadataPageCached(options);
  revalidateMediaKey(true);
  await expect(getGridMetadataPageCached(options)).resolves.toBe(fresh);
  finishOld({ photos: [], hasMore: false });
  await pending;
  await expect(getGridMetadataPageCached(options)).resolves.toBe(fresh);
  expect(load).toHaveBeenCalledTimes(2);
  revalidateMediaKey(true);
});

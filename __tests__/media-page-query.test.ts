import { parseMediaFromDb, type Media, type MediaDb } from '@/media';
import { getGridMetadataPage, getMedia, getMediaNearId, getMediaPage } from '@/media/query';
import { query } from '@/platforms/postgres';

jest.mock('../src/platforms/postgres', () => ({ query: jest.fn() }));
jest.mock('../src/db/query', () => ({
  safelyQuery: (run: () => unknown) => run(),
}));
jest.mock('../src/media', () => ({ parseMediaFromDb: jest.fn() }));
jest.mock('../src/media/storage/virtual', () => ({ isVirtualStorageVideoId: () => false }));
jest.mock('../src/platforms/storage', () => ({}));

const mediaRow = (id: string, url: string) => ({ id, url }) as MediaDb;
const record = (rows: MediaDb[]) => ({
  rows,
  command: 'SELECT',
  rowCount: rows.length,
  oid: 0,
  fields: [],
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(parseMediaFromDb).mockImplementation(
    row => row as unknown as Media,
  );
});

it('uses a raw lookahead without adding its media to the current page', async () => {
  const first = mediaRow('a', 'https://example.test/a');
  const duplicate = mediaRow('duplicate', 'https://example.test/a');
  const later = mediaRow('b', 'https://example.test/b');
  const select = jest.mocked(query);
  select.mockResolvedValueOnce(record([first, duplicate, later]));
  select.mockResolvedValueOnce(record([later]));

  const options = { excludeFromFeeds: true, limit: 2 };
  await expect(getMediaPage(options)).resolves.toEqual({
    photos: [first], hasMore: true,
  });
  await expect(getMediaPage({ ...options, offset: 2 })).resolves.toEqual({
    photos: [later], hasMore: false,
  });
  expect(select.mock.calls).toEqual([
    [expect.stringContaining('exclude_from_feeds IS NOT TRUE'), [3, 0]],
    [expect.stringContaining('exclude_from_feeds IS NOT TRUE'), [3, 2]],
  ]);
  expect(parseMediaFromDb).toHaveBeenCalledTimes(3);
});

it('keeps a page open when parsing skips every displayed row', async () => {
  const invalid = mediaRow('invalid', 'https://example.test/invalid');
  const later = mediaRow('b', 'https://example.test/b');
  const parse = jest.mocked(parseMediaFromDb);
  parse.mockImplementationOnce(() => { throw new Error('Invalid row'); });
  jest.mocked(query).mockResolvedValueOnce(record([invalid, later]));
  const reportError = jest.spyOn(console, 'error').mockImplementation(() => {});

  try {
    await expect(getMediaPage({ limit: 1 })).resolves.toEqual({
      photos: [], hasMore: true,
    });
    expect(parse).toHaveBeenCalledTimes(1);
  } finally {
    reportError.mockRestore();
  }
});

it('keeps the existing list query limit when no lookahead is requested', async () => {
  const first = mediaRow('a', 'https://example.test/a');
  const select = jest.mocked(query);
  select.mockResolvedValueOnce(record([first]));

  await expect(getMedia({ limit: 2, offset: 6 })).resolves.toEqual([first]);
  expect(select).toHaveBeenCalledWith(expect.any(String), [2, 6]);
});

it('projects background thumbnail metadata without replacing the page window', async () => {
  const first = mediaRow('a', 'https://example.test/a');
  const later = mediaRow('b', 'https://example.test/b');
  const select = jest.mocked(query);
  select.mockResolvedValueOnce(record([first, later]));
  await expect(getGridMetadataPage({ limit: 1, offset: 144 })).resolves.toEqual({
    photos: [first], hasMore: true,
  });
  const [sql, parameters] = select.mock.lastCall!;
  expect(sql).toMatch(/SELECT p\.id, p\.url, p\.extension,\s+p\.media_type/);
  expect(sql).toContain('p.poster_url, p.preview_url');
  expect(sql).not.toContain('p.*');
  expect(sql).not.toContain('recipe_data');
  expect(sql).toContain('octet_length(p.blur_data) > 6000');
  expect(parameters).toEqual([2, 144]);
  expect(parseMediaFromDb).toHaveBeenCalledWith(first, 'card');
});

it('projects the initial grid page with the original placeholders and sort', async () => {
  const select = jest.mocked(query);
  select.mockResolvedValueOnce(record([]));
  await getGridMetadataPage({ limit: 48, sortBy: 'createdAt', sortWithPriority: true }, 'initial');
  const [sql, parameters] = select.mock.lastCall!;
  expect(sql).toContain('p.blur_data AS blur_data');
  expect(sql).toContain('ORDER BY p.priority_order ASC, p.created_at DESC, p.id DESC');
  expect(sql).not.toContain('p.*');
  expect(sql).not.toContain('octet_length');
  expect(parameters).toEqual([49, 0]);
});

it('deduplicates eligible shuffle rows before applying the cursor and reading card data', async () => {
  const select = jest.mocked(query);
  const card = mediaRow('next-row', 'https://example.test/next');
  const lookahead = mediaRow('lookahead', 'https://example.test/lookahead');
  const shuffleSeed = 'a'.repeat(32);
  select.mockResolvedValueOnce(record([card, lookahead]));
  await expect(getGridMetadataPage({
    sortBy: 'shuffle', shuffleSeed, shuffleAfterId: 'prior-row', excludeFromFeeds: true, limit: 1,
  })).resolves.toEqual({ photos: [card], hasMore: true, shuffleAfterId: card.id });
  const [sql, parameters] = select.mock.lastCall!;
  expect(sql).toMatch(/SELECT MIN\(p\.id\) AS id FROM media p\s+WHERE[^]*exclude_from_feeds IS NOT TRUE[^]*GROUP BY LOWER\(p\.url\)\s*\) p\s+WHERE/);
  expect(sql).toContain(`WHERE (md5('${shuffleSeed}' || p.id), p.id) > (md5('${shuffleSeed}' || $1::text), $1::text)`);
  expect(sql).toContain('JOIN shuffle_page ON shuffle_page.id = p.id');
  expect(parameters).toEqual(['prior-row', 2, 0]);
});

it.each(['full', 'cards'] as const)('keeps the primary image placeholder in the %s nearby projection', async projection => {
  const primary = { ...mediaRow('primary', 'https://example.test/primary'), row_number: '5' };
  const select = jest.mocked(query);
  select.mockResolvedValueOnce(record([primary]));
  await expect(getMediaNearId(primary.id, { limit: 25 }, projection)).resolves.toEqual({
    photos: [primary], indexNumber: 5,
  });
  const [sql, parameters] = select.mock.lastCall!;
  expect(sql).toMatch(/SELECT DISTINCT ON \(LOWER\(p\.url\)\)/);
  expect(sql).toContain('m.id <> $1');
  expect(sql).toContain('WHERE id = $1');
  expect(sql).toContain('ORDER BY nearby.row_number');
  expect(parameters).toEqual([primary.id, 12, 12]);
  expect(parseMediaFromDb).toHaveBeenCalledWith(primary, projection === 'cards' ? 'card' : undefined);
  if (projection === 'cards') {
    expect(sql).toContain('m.poster_url, m.preview_url');
    expect(sql).toContain('m.transcode_status');
    expect(sql).not.toContain('jsonb_populate_record');
  }
});

it('ranks shuffled detail neighbors from the same eligible URL representatives as Grid', async () => {
  const select = jest.mocked(query);
  const shuffleSeed = 'b'.repeat(32);
  const card = { ...mediaRow('selected', 'https://example.test/selected'), row_number: '126' };
  select.mockResolvedValueOnce(record([card]));

  await expect(getMediaNearId(card.id, {
    sortBy: 'shuffle', shuffleSeed, excludeFromFeeds: true, limit: 25,
  }, 'cards')).resolves.toEqual({ photos: [card], indexNumber: 126 });

  const [sql, parameters] = select.mock.lastCall!;
  expect(sql).toMatch(/SELECT MIN\(p\.id\) AS id FROM media p\s+WHERE[^]*exclude_from_feeds IS NOT TRUE[^]*GROUP BY LOWER\(p\.url\)/);
  expect(sql).not.toContain('DISTINCT ON');
  expect(sql).toContain(`OVER (ORDER BY md5('${shuffleSeed}' || id), id)`);
  expect(parameters).toEqual([card.id, 12, 12]);
});

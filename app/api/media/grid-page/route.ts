import { NextRequest, NextResponse } from 'next/server';
import { promisify } from 'node:util';
import { constants, gzip } from 'node:zlib';
import { z } from 'zod';
import { getGridMetadataPageCached, getMediaPageCached } from '@/media/cache';
import { GRID_METADATA_PAGE_SIZE } from '@/media';
import { isShuffleSeed, SORT_BY_OPTIONS } from '@/media/sort';
import { INFINITE_SCROLL_FULL_MULTIPLE } from '@/media/loading-policy';

const text = z.string().max(1024);
const privateResponse = { 'Cache-Control': 'private, no-store', Vary: 'Accept-Encoding' };
const gzipResponse = promisify(gzip);
const camera = z.object({ make: text.optional(), model: text.optional() });
const fields = z.object({
  offset: z.number().int().nonnegative().max(2_147_483_647),
  limit: z.number().int().min(1).max(GRID_METADATA_PAGE_SIZE),
  sortBy: z.enum(SORT_BY_OPTIONS.map(({ sortBy }) => sortBy)).optional(),
  sortWithPriority: z.boolean().optional(),
  shuffleSeed: z.string().refine(isShuffleSeed).optional(),
  shuffleAfterId: z.string().min(1).max(128).optional(),
  excludeFromFeeds: z.boolean().optional(),
  excludeIds: z.array(z.string().max(128)).max(100).optional(),
  query: text.optional(),
  album: z.object({ id: text, slug: text, title: text }).optional(),
  category: text.optional(),
  contentType: text.optional(),
  performer: text.optional(),
  recent: z.boolean().optional(),
  studio: text.optional(),
  year: z.string().regex(/^\d{1,4}$/).optional(),
  camera: camera.optional(),
  lens: camera.optional(),
  tag: text.optional(),
  recipe: text.optional(),
  film: text.optional(),
  focal: z.number().finite().optional(),
}).refine(options => options.sortBy === 'shuffle'
  ? options.shuffleSeed !== undefined
  : options.shuffleSeed === undefined && options.shuffleAfterId === undefined);

export async function GET(request: NextRequest) {
  const parameters = request.nextUrl.searchParams.get('page') ?? '';
  const view = request.nextUrl.searchParams.get('view') ?? 'grid';
  const options = fields.safeParse(parseParameters(parameters));
  if (!options.success || (view !== 'grid' && view !== 'full') ||
      (view === 'full' && options.data.limit > INFINITE_SCROLL_FULL_MULTIPLE)) {
    return NextResponse.json({ error: 'Invalid grid page' }, {
      status: 400,
      headers: privateResponse,
    });
  }

  try {
    const page = view === 'full'
      ? await getMediaPageCached({
        offset: options.data.offset,
        limit: options.data.limit,
        sortBy: options.data.sortBy,
        sortWithPriority: options.data.sortWithPriority,
        shuffleSeed: options.data.shuffleSeed,
        shuffleAfterId: options.data.shuffleAfterId,
        excludeFromFeeds: true,
        hidden: 'exclude',
      })
      : await getGridMetadataPageCached({ ...options.data, hidden: 'exclude' });
    const body = JSON.stringify(page);
    const headers = { ...privateResponse, 'Content-Type': 'application/json' };
    if (body.length < 1024 || !acceptsGzip(request.headers.get('accept-encoding'))) {
      return new Response(body, { headers });
    }
    const compressed = await gzipResponse(body, { level: constants.Z_BEST_SPEED });
    return new Response(new Uint8Array(compressed), {
      headers: { ...headers, 'Content-Encoding': 'gzip' },
    });
  } catch {
    return NextResponse.json({ error: 'Could not load grid page' }, {
      status: 503,
      headers: privateResponse,
    });
  }
}

function acceptsGzip(header: string | null): boolean {
  let wildcard = false;
  for (const entry of header?.split(',') ?? []) {
    const [encoding, ...parameters] = entry.trim().toLowerCase().split(';');
    const quality = parameters.find(parameter => /^\s*q\s*=/.test(parameter));
    const accepted = quality === undefined || Number(quality.split('=')[1]) > 0;
    if (encoding.trim() === 'gzip') { return accepted; }
    if (encoding.trim() === '*') { wildcard = accepted; }
  }
  return wildcard;
}

function parseParameters(parameters: string): unknown {
  if (parameters.length > 12_000) { return undefined; }
  try { return JSON.parse(parameters); } catch { return undefined; }
}

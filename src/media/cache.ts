import {
  revalidatePath,
  revalidateTag,
  unstable_cache,
  unstable_noStore,
} from 'next/cache';
import {
  getMedia,
  getMediaPage,
  getGridMetadataPage,
  type MediaPage,
  getUniqueCategories,
  getUniqueCameras,
  getUniquePerformers,
  getUniqueTags,
  getUniqueFilms,
  getMediaNearId,
  getMediaMostRecentUpdate,
  getMediaMeta,
  getUniqueFocalLengths,
  getUniqueLenses,
  getUniqueRecipes,
  getUniqueStudios,
  getUniqueVideoContentTypes,
  getUniqueYears,
  countMediaProcessing,
  getPendingMediaProcessing,
  getPendingMediaProcessingCount,
  getMediaInNeedOfUpdateCount,
} from '@/media/query';
import { resolveDetailPrimary } from './detail-primary';
import { areOptionsSensitive, type MediaQueryOptions } from '@/db';
import {
  parseCachedMediaDates,
  parseCachedMediaItemsDates,
  RELATED_GRID_MEDIA_TO_SHOW,
  type Media,
} from '@/media';
import { createCameraKey } from '@/camera';
import {
  PATHS_ADMIN,
  PATHS_TO_CACHE,
  PATH_ADMIN,
  PATH_FULL,
  PATH_GRID,
  PATH_ROOT,
  PREFIX_CAMERA,
  PREFIX_CATEGORY,
  PREFIX_CONTENT_TYPE,
  PREFIX_FILM,
  PREFIX_FOCAL_LENGTH,
  PREFIX_LENS,
  PREFIX_PERFORMER,
  PREFIX_RECIPE,
  PREFIX_RECENTS,
  PREFIX_STUDIO,
  PREFIX_TAG,
  pathForMedia,
  PREFIX_YEAR,
  PREFIX_ALBUM,
} from '@/app/path';
import { createLensKey } from '@/lens';
import { BLUR_ENABLED, USER_DEFAULT_SORT_OPTIONS } from '@/app/config';
import { getDisplayTranscodeStatus } from './processing-status';
import { getRelatedMediaWindow } from './related-media-window';
import { getResizableGridPlaceholder } from './grid-placeholder';

// Table key
export const KEY_MEDIA     = 'photos';
const KEY_MEDIA_ITEM        = 'media';
// Field keys
const KEY_CAMERAS           = 'cameras';
const KEY_LENSES            = 'lenses';
const KEY_ALBUMS            = 'albums';
const KEY_TAGS              = 'tags';
const KEY_CATEGORIES        = 'categories';
const KEY_STUDIOS           = 'studios';
const KEY_PERFORMERS        = 'performers';
const KEY_CONTENT_TYPES     = 'content-types';
const KEY_FILMS             = 'films';
const KEY_RECIPES           = 'recipes';
const KEY_FOCAL_LENGTHS     = 'focal-lengths';
const KEY_YEARS             = 'years';
// Type keys
const KEY_COUNT             = 'count';
const KEY_DATE_RANGE        = 'date-range';
const MAX_CACHE_TAG_LENGTH = 256;
const MAX_RECENT_SHUFFLE_GRID_PAGES = 4;
const RECENT_SHUFFLE_GRID_PAGE_MS = 30_000;
const MAX_RECENT_SHUFFLE_DETAIL_WINDOWS = 12;
const RECENT_SHUFFLE_DETAIL_WINDOW_MS = 15_000;
const pendingFullPageReads = new Map<string, Promise<MediaPage>>();
const pendingGridPageReads = new Map<string, Promise<MediaPage>>();
type RecentRead<T> = { value: T, expiresAt: number };
type NearbyMedia = Awaited<ReturnType<typeof getMediaNearId>>;
type ShuffleReadCache = {
  pages: Map<string, RecentRead<MediaPage>>
  nearby: Map<string, RecentRead<NearbyMedia>>
  revision: number
};
// Next can load pages, APIs, and edit actions in separate bundles.
const shuffleReadCache = (globalThis as typeof globalThis & {
  mediaPanelShuffleReadCache?: ShuffleReadCache;
}).mediaPanelShuffleReadCache ??= { pages: new Map(), nearby: new Map(), revision: 0 };
const pendingNearbyReads = new Map<string, ReturnType<typeof getMediaNearId>>();
const pendingDetailPrimaryReads = new Map<string, Promise<Media | undefined>>();

// Concurrent requests can miss Next's data cache for the same catalog read.
const sharePendingMediaRead = <T>(
  reads: Map<string, Promise<T>>,
  key: string,
  read: () => Promise<T>,
) => {
  const pending = reads.get(key);
  if (pending) { return pending; }
  const request = read().finally(() => {
    if (reads.get(key) === request) { reads.delete(key); }
  });
  reads.set(key, request);
  return request;
};

const readRecentShuffle = <T>(
  entries: Map<string, RecentRead<T>>,
  pending: Map<string, Promise<T>>,
  key: string,
  capacity: number,
  ttl: number,
  read: () => Promise<T>,
  cacheValue: (value: T) => boolean = () => true,
) => {
  const cached = entries.get(key);
  if (cached) {
    entries.delete(key);
    if (cached.expiresAt > Date.now()) {
      entries.set(key, cached);
      return Promise.resolve(cached.value);
    }
  }
  const revision = shuffleReadCache.revision;
  return sharePendingMediaRead(pending, `${revision}:${key}`, async () => {
    const value = await read();
    if (revision === shuffleReadCache.revision && cacheValue(value)) {
      entries.set(key, { value, expiresAt: Date.now() + ttl });
      if (entries.size > capacity) {
        const oldest = entries.keys().next();
        if (!oldest.done) { entries.delete(oldest.value); }
      }
    }
    return value;
  });
};

const getCacheKeyForMediaQueryOptions = (
  options: MediaQueryOptions,
  option: keyof MediaQueryOptions,
): string | null => {
  switch (option) {
  // Complex keys
    case 'camera': {
      const camera = options[option];
      return camera ? `${option}-${createCameraKey(camera)}` : null;
    }
    case 'lens': {
      const lens = options[option];
      return lens ? `${option}-${createLensKey(lens)}` : null;
    }
    case 'album': {
      const album = options[option];
      return album ? album.slug : null;
    }
    case 'takenBefore':
    case 'takenAfterInclusive': 
    case 'updatedBefore': {
      const value = options[option];
      return value ? `${option}-${value.toISOString()}` : null;
    }
    // Primitive keys
    default:
      const value = options[option];
      return value !== undefined ? `${option}-${value}` : null;
  }
};

const getMediaCacheKeys = (options: MediaQueryOptions = {}) => {
  const tags: string[] = [];

  Object.keys(options).forEach(key => {
    const tag = getCacheKeyForMediaQueryOptions(
      options,
      key as keyof MediaQueryOptions,
    );
    if (tag) { tags.push(tag); }
  });

  return tags;
};

const getMediaCacheTags = (options: MediaQueryOptions = {}) => [
  KEY_MEDIA,
  ...getMediaCacheKeys(options),
];

const getCacheOptions = (
  tags: string[],
  revalidate?: number,
) => ({
  // Exclusions distinguish page cache keys. They are never invalidation
  // targets, and a single batch of IDs can exceed Next's tag-length limit.
  tags: Array.from(new Set(tags.filter(tag =>
    !tag.startsWith('excludeIds-') && tag.length <= MAX_CACHE_TAG_LENGTH,
  ))),
  ...(revalidate === undefined ? {} : { revalidate }),
});

export const revalidateMediaKey = (immediate = false) => {
  pendingFullPageReads.clear();
  pendingGridPageReads.clear();
  shuffleReadCache.pages.clear();
  shuffleReadCache.nearby.clear();
  shuffleReadCache.revision++;
  pendingNearbyReads.clear();
  pendingDetailPrimaryReads.clear();
  return revalidateTag(KEY_MEDIA, immediate ? { expire: 0 } : 'max');
};

export const revalidateAlbumsKey = () =>
  revalidateTag(KEY_ALBUMS, 'max');

export const revalidateTagsKey = () =>
  revalidateTag(KEY_TAGS, 'max');

export const revalidateCategoriesKey = () =>
  revalidateTag(KEY_CATEGORIES, 'max');

export const revalidateStudiosKey = () =>
  revalidateTag(KEY_STUDIOS, 'max');

export const revalidatePerformersKey = () =>
  revalidateTag(KEY_PERFORMERS, 'max');

export const revalidateContentTypesKey = () =>
  revalidateTag(KEY_CONTENT_TYPES, 'max');

export const revalidateRecipesKey = () =>
  revalidateTag(KEY_RECIPES, 'max');

export const revalidateCamerasKey = () =>
  revalidateTag(KEY_CAMERAS, 'max');

export const revalidateLensesKey = () =>
  revalidateTag(KEY_LENSES, 'max');

export const revalidateFilmsKey = () =>
  revalidateTag(KEY_FILMS, 'max');

export const revalidateFocalLengthsKey = () =>
  revalidateTag(KEY_FOCAL_LENGTHS, 'max');

export const revalidateYearsKey = () =>
  revalidateTag(KEY_YEARS, 'max');

export const revalidateAllKeys = (immediateMedia = false) => {
  revalidateMediaKey(immediateMedia);
  revalidateAlbumsKey();
  revalidateTagsKey();
  revalidateCategoriesKey();
  revalidateStudiosKey();
  revalidatePerformersKey();
  revalidateContentTypesKey();
  revalidateCamerasKey();
  revalidateLensesKey();
  revalidateFilmsKey();
  revalidateRecipesKey();
  revalidateFocalLengthsKey();
  revalidateYearsKey();
};

export const revalidateAdminPaths = () => {
  PATHS_ADMIN.forEach(path => revalidatePath(path));
};

export const revalidateAllKeysAndPaths = (immediateMedia = false) => {
  revalidateAllKeys(immediateMedia);
  PATHS_TO_CACHE.forEach(path => revalidatePath(path, 'layout'));
};

export const revalidateMedia = (photoId: string) => {
  // Tags
  // Processing callbacks must expire the old status before the next detail
  // request. Stale-while-revalidate would serve 'pending' one more time.
  revalidateMediaKey(true);
  revalidateTag(photoId, { expire: 0 });
  revalidateYearsKey();
  revalidateCamerasKey();
  revalidateLensesKey();
  revalidateAlbumsKey();
  revalidateTagsKey();
  revalidateCategoriesKey();
  revalidateStudiosKey();
  revalidatePerformersKey();
  revalidateContentTypesKey();
  revalidateFilmsKey();
  revalidateRecipesKey();
  revalidateFocalLengthsKey();
  // Paths
  revalidatePath(pathForMedia({ photo: photoId }), 'layout');
  revalidatePath(PATH_ROOT, 'layout');
  revalidatePath(PATH_GRID, 'layout');
  revalidatePath(PATH_FULL, 'layout');
  revalidatePath(PREFIX_CAMERA, 'layout');
  revalidatePath(PREFIX_CATEGORY, 'layout');
  revalidatePath(PREFIX_CONTENT_TYPE, 'layout');
  revalidatePath(PREFIX_LENS, 'layout');
  revalidatePath(PREFIX_ALBUM, 'layout');
  revalidatePath(PREFIX_TAG, 'layout');
  revalidatePath(PREFIX_PERFORMER, 'layout');
  revalidatePath(PREFIX_FILM, 'layout');
  revalidatePath(PREFIX_RECIPE, 'layout');
  revalidatePath(PREFIX_RECENTS, 'layout');
  revalidatePath(PREFIX_STUDIO, 'layout');
  revalidatePath(PREFIX_FOCAL_LENGTH, 'layout');
  revalidatePath(PREFIX_YEAR, 'layout');
  revalidatePath(PATH_ADMIN, 'layout');
};

// Cache

export function getMediaCached(id: string, includeHidden?: boolean): Promise<ReturnType<typeof parseCachedMediaDates> | undefined>;
export function getMediaCached(options?: MediaQueryOptions): Promise<ReturnType<typeof parseCachedMediaItemsDates>>;
export function getMediaCached(
  arg?: string | MediaQueryOptions,
  includeHidden?: boolean,
) {
  if (typeof arg === 'string') {
    return unstable_cache(
      () => getMedia(arg, includeHidden),
      [KEY_MEDIA, KEY_MEDIA_ITEM, arg],
      getCacheOptions([KEY_MEDIA, KEY_MEDIA_ITEM, arg]),
    )().then(photo => photo ? parseCachedMediaDates(photo) : undefined);
  }
  const options = arg ?? {};
  return unstable_cache(
    () => getMedia(options),
    [KEY_MEDIA, ...getMediaCacheKeys(options)],
    getCacheOptions(getMediaCacheTags(options)),
  )().then(parseCachedMediaItemsDates);
}

const parseCachedMediaPage = ({ photos, ...page }: MediaPage): MediaPage => ({
  ...page,
  photos: parseCachedMediaItemsDates(photos),
});

export const getMediaPageCached = (options: Parameters<typeof getMediaPage>[0]) => {
  const pageKey = JSON.stringify(options);
  // Intent prefetch and a click can overlap on a cold Full feed.
  const readPage = () => sharePendingMediaRead(pendingFullPageReads, pageKey, () => getMediaPage(options));
  if (options.sortBy === 'shuffle') { return readPage(); }
  return unstable_cache(
    readPage,
    [KEY_MEDIA, 'page', ...getMediaCacheKeys(options)],
    getCacheOptions(getMediaCacheTags(options)),
  )().then(parseCachedMediaPage);
};

const compactGridPlaceholders = (photos: Media[]) =>
  BLUR_ENABLED && photos.some(getResizableGridPlaceholder)
    ? import('./grid-video-placeholders')
      .then(({ compactGridVideoPlaceholders }) => compactGridVideoPlaceholders(photos))
      .catch(() => photos)
    : Promise.resolve(photos);

export const getGridMediaPageCached = (options: Parameters<typeof getMediaPage>[0]) => {
  // A fresh Shuffle seed is a cold page read. Use the bounded card projection
  // so the first render never waits for a batch of placeholder transcodes.
  if (options.sortBy === 'shuffle') { return getGridMetadataPageCached(options); }
  const pageKey = `initial:${JSON.stringify(options)}`;
  const readPage = () => sharePendingMediaRead(pendingGridPageReads, pageKey, async () => {
    const page = await getGridMetadataPage(options, 'initial');
    return { ...page, photos: await compactGridPlaceholders(page.photos) };
  });
  return unstable_cache(
    readPage,
    [KEY_MEDIA, 'grid-page', ...getMediaCacheKeys(options)],
    getCacheOptions(getMediaCacheTags(options)),
  )().then(parseCachedMediaPage);
};

export const getGridMetadataPageCached = (options: Parameters<typeof getGridMetadataPage>[0]) => {
  const pageKey = JSON.stringify(options);
  const readPage = () => sharePendingMediaRead(pendingGridPageReads, pageKey, () => getGridMetadataPage(options));
  if (options.sortBy === 'shuffle') {
    if (!options.shuffleSeed || areOptionsSensitive(options) || options.includeMissingStorageStatus) {
      return readPage();
    }
    // Back can replay the same seed and cursor without filling Next's Data Cache.
    return readRecentShuffle(shuffleReadCache.pages, pendingGridPageReads, pageKey,
      MAX_RECENT_SHUFFLE_GRID_PAGES, RECENT_SHUFFLE_GRID_PAGE_MS,
      () => getGridMetadataPage(options));
  }
  // Other reads are JSON responses. Cached ISO strings can pass through
  // directly because the browser already restores dates after decoding.
  return unstable_cache(
    readPage,
    [KEY_MEDIA, 'grid-card-metadata-page', pageKey],
    getCacheOptions(getMediaCacheTags(options)),
  )();
};

// Share only overlapping reads. Status refreshes and repeat visits still see
// the latest primary row after the current database request settles.
export const getMediaDetailPrimary = (photoId: string, includeHidden = false) =>
  sharePendingMediaRead(
    pendingDetailPrimaryReads,
    JSON.stringify([photoId, includeHidden]),
    () => getMedia(photoId, includeHidden),
  );

export const getMediaNearIdCached = (
  photoId: string,
  requestedOptions: MediaQueryOptions,
  loadPrimary = (includeHidden: boolean) => getMediaDetailPrimary(photoId, includeHidden),
  projection: 'full' | 'cards' = 'full',
) => {
  // Detail routes can be statically generated/ISR cached. Reading the
  // account session here made a cache miss call `auth()` during static
  // rendering, which Next.js correctly rejected as DYNAMIC_SERVER_USAGE.
  // Resolve the public default in the cache key instead; account-specific
  // sort controls still update the grid links and explicitly supplied
  // sortBy values continue to take precedence.
  const options = {
    ...USER_DEFAULT_SORT_OPTIONS,
    ...requestedOptions,
  };
  const cacheKeys = [KEY_MEDIA, ...getMediaCacheKeys(options)];
  const fetchNearby = async (id: string, queryOptions: MediaQueryOptions) => {
    const nearby = await getMediaNearId(id, queryOptions, projection);
    if (!BLUR_ENABLED || projection === 'cards') { return nearby; }
    // Navigation needs both sides of the current item, but only the cards
    // in the displayed window need resized placeholders.
    const grid = getRelatedMediaWindow(nearby.photos, id, RELATED_GRID_MEDIA_TO_SHOW);
    const compacted = await compactGridPlaceholders(grid);
    if (compacted === grid) { return nearby; }
    const byId = new Map(compacted.map(photo => [photo.id, photo]));
    return { ...nearby, photos: nearby.photos.map(photo => byId.get(photo.id) ?? photo) };
  };
  const readNearby = (id: string, queryOptions: MediaQueryOptions) => {
    const key = JSON.stringify([projection, id, queryOptions]);
    const read = () => fetchNearby(id, queryOptions);
    if (projection !== 'cards' || queryOptions.sortBy !== 'shuffle' ||
        !queryOptions.shuffleSeed || areOptionsSensitive(queryOptions)) {
      return sharePendingMediaRead(pendingNearbyReads, key, read);
    }
    return readRecentShuffle(shuffleReadCache.nearby, pendingNearbyReads, key,
      MAX_RECENT_SHUFFLE_DETAIL_WINDOWS, RECENT_SHUFFLE_DETAIL_WINDOW_MS,
      read,
      nearby => nearby.indexNumber !== undefined);
  };
  const read = options.sortBy === 'shuffle' ? readNearby : unstable_cache(
    readNearby,
    [projection === 'cards' ? 'detail-nearby-card-metadata' : 'detail-nearby-metadata', ...cacheKeys],
    getCacheOptions(cacheKeys),
  );
  return read(photoId, options)
    .catch(error => {
      // Do not turn a transient related-items query failure into a broken
      // detail page. The primary item is independently readable and can
      // render alone.
      console.error('Failed to load related media', { photoId, error });
      return {
        photos: [],
        indexNumber: undefined,
      };
    })
    .then(async ({ photos, indexNumber }) => {
      const resolved = await resolveDetailPrimary(
        photoId,
        photos,
        loadPrimary,
        {
          hidden: options.hidden,
          // Processing can finish after the nearby set was cached.
          shouldRefresh: photo => Boolean(getDisplayTranscodeStatus(photo)),
        },
      );
      const { photo, photos: currentPhotos } = resolved;
      const parsedPhotos = parseCachedMediaItemsDates(currentPhotos);
      return {
        photo: photo ? parseCachedMediaDates(photo) : undefined,
        photos: parsedPhotos,
        photosGrid: getRelatedMediaWindow(
          parsedPhotos,
          photoId,
          RELATED_GRID_MEDIA_TO_SHOW,
        ),
        indexNumber,
      };
    });
};

export const getMediaMetaCached = unstable_cache(
  getMediaMeta,
  [KEY_MEDIA, KEY_COUNT, KEY_DATE_RANGE],
  getCacheOptions([KEY_MEDIA]),
);

export const getMediaMostRecentUpdateCached =
  unstable_cache(
    () => getMediaMostRecentUpdate(),
    [KEY_MEDIA, KEY_COUNT, KEY_DATE_RANGE],
    getCacheOptions([KEY_MEDIA]),
  );

export const countMediaProcessingCached =
  unstable_cache(
    () => countMediaProcessing(),
    [KEY_MEDIA, 'processing-count'],
    getCacheOptions([KEY_MEDIA]),
  );

export const getPendingMediaProcessingCached = (limit?: number, offset?: number) =>
  unstable_cache(
    () => getPendingMediaProcessing(limit, offset),
    [KEY_MEDIA, 'processing-list', String(limit ?? 1000), String(offset ?? 0)],
    getCacheOptions([KEY_MEDIA], 5),
  )().then(parseCachedMediaItemsDates);

export const getPendingMediaProcessingCountCached = () =>
  unstable_cache(
    getPendingMediaProcessingCount,
    [KEY_MEDIA, 'processing-list-count'],
    getCacheOptions([KEY_MEDIA], 5),
  )();

export const getMediaInNeedOfUpdateCountCached =
  unstable_cache(
    () => getMediaInNeedOfUpdateCount(),
    [KEY_MEDIA, 'needs-update-count'],
    getCacheOptions([KEY_MEDIA]),
  );

export const getUniqueTagsCached =
  unstable_cache(
    getUniqueTags,
    [KEY_MEDIA, KEY_TAGS],
    getCacheOptions([KEY_MEDIA, KEY_TAGS]),
  );

export const getUniqueCategoriesCached =
  unstable_cache(
    getUniqueCategories,
    [KEY_MEDIA, KEY_CATEGORIES],
    getCacheOptions([KEY_MEDIA, KEY_CATEGORIES]),
  );

export const getUniqueStudiosCached =
  unstable_cache(
    getUniqueStudios,
    [KEY_MEDIA, KEY_STUDIOS],
    getCacheOptions([KEY_MEDIA, KEY_STUDIOS]),
  );

export const getUniquePerformersCached =
  unstable_cache(
    getUniquePerformers,
    [KEY_MEDIA, KEY_PERFORMERS],
    getCacheOptions([KEY_MEDIA, KEY_PERFORMERS]),
  );

export const getUniqueVideoContentTypesCached =
  unstable_cache(
    getUniqueVideoContentTypes,
    [KEY_MEDIA, KEY_CONTENT_TYPES],
    getCacheOptions([KEY_MEDIA, KEY_CONTENT_TYPES]),
  );

export const getUniqueCamerasCached =
  unstable_cache(
    getUniqueCameras,
    [KEY_MEDIA, KEY_CAMERAS],
    getCacheOptions([KEY_MEDIA, KEY_CAMERAS]),
  );

export const getUniqueLensesCached =
  unstable_cache(
    getUniqueLenses,
    [KEY_MEDIA, KEY_LENSES],
    getCacheOptions([KEY_MEDIA, KEY_LENSES]),
  );

export const getUniqueFilmsCached =
  unstable_cache(
    getUniqueFilms,
    [KEY_MEDIA, KEY_FILMS],
    getCacheOptions([KEY_MEDIA, KEY_FILMS]),
  );

export const getUniqueRecipesCached =
  unstable_cache(
    getUniqueRecipes,
    [KEY_MEDIA, KEY_RECIPES],
    getCacheOptions([KEY_MEDIA, KEY_RECIPES]),
  );

export const getUniqueFocalLengthsCached =
  unstable_cache(
    getUniqueFocalLengths,
    [KEY_MEDIA, KEY_FOCAL_LENGTHS],
    getCacheOptions([KEY_MEDIA, KEY_FOCAL_LENGTHS]),
  );

export const getUniqueYearsCached =
  unstable_cache(
    getUniqueYears,
    [KEY_MEDIA, KEY_YEARS],
    getCacheOptions([KEY_MEDIA, KEY_YEARS]),
  );

// No store

export function getMediaNoStore(id: string, includeHidden?: boolean): Promise<ReturnType<typeof parseCachedMediaDates> | undefined>;
export function getMediaNoStore(options?: MediaQueryOptions): Promise<ReturnType<typeof parseCachedMediaItemsDates>>;
export function getMediaNoStore(
  arg?: string | MediaQueryOptions,
  includeHidden?: boolean,
) {
  unstable_noStore();
  if (typeof arg === 'string') {
    return getMedia(arg, includeHidden)
      .then(photo => photo ? parseCachedMediaDates(photo) : undefined);
  }
  return getMedia(arg ?? {}).then(parseCachedMediaItemsDates);
}

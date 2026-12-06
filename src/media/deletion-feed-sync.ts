'use client';

const DELETED_MEDIA_STORAGE_KEY = 'media-panel:completed-deletions';
const MAX_REMEMBERED_DELETED_MEDIA = 512;

let isLoaded = false;
let deletedMediaIds: string[] = [];
let snapshot = '';
const listeners = new Set<() => void>();

const isMediaId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 256;

const loadDeletedMedia = () => {
  if (isLoaded) { return; }
  isLoaded = true;
  try {
    const value: unknown = JSON.parse(
      window.sessionStorage.getItem(DELETED_MEDIA_STORAGE_KEY) || '[]',
    );
    if (Array.isArray(value)) {
      deletedMediaIds = Array.from(new Set(value.filter(isMediaId)))
        .slice(-MAX_REMEMBERED_DELETED_MEDIA);
    }
  } catch {}
  snapshot = deletedMediaIds.join('\n');
};

export const subscribeToDeletedMedia = (listener: () => void) => {
  loadDeletedMedia();
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const getDeletedMediaSnapshot = () => {
  if (typeof window === 'undefined') { return ''; }
  loadDeletedMedia();
  return snapshot;
};

export const getServerDeletedMediaSnapshot = () => '';

export const getDeletedMediaIds = (deletedMediaSnapshot: string) =>
  new Set(deletedMediaSnapshot ? deletedMediaSnapshot.split('\n') : []);

export const markMediaDeletionCompleted = (mediaId: string) => {
  if (!isMediaId(mediaId) || typeof window === 'undefined') { return; }
  loadDeletedMedia();
  if (deletedMediaIds.includes(mediaId)) { return; }
  deletedMediaIds = [...deletedMediaIds, mediaId].slice(-MAX_REMEMBERED_DELETED_MEDIA);
  snapshot = deletedMediaIds.join('\n');
  try {
    window.sessionStorage.setItem(
      DELETED_MEDIA_STORAGE_KEY,
      JSON.stringify(deletedMediaIds),
    );
  } catch {}
  listeners.forEach(listener => listener());
};

export const filterDeletedMedia = <T extends { id: string }>(
  media: T[],
  deletedMediaSnapshot: string | ReadonlySet<string>,
) => {
  const deletedIds = typeof deletedMediaSnapshot === 'string'
    ? getDeletedMediaIds(deletedMediaSnapshot)
    : deletedMediaSnapshot;
  if (!deletedIds.size) { return media; }
  const firstRemoved = media.findIndex(item => deletedIds.has(item.id));
  if (firstRemoved === -1) { return media; }
  const remaining = media.slice(0, firstRemoved);
  for (let index = firstRemoved + 1; index < media.length; index++) {
    const item = media[index];
    if (!deletedIds.has(item.id)) { remaining.push(item); }
  }
  return remaining;
};

export const createDeletedMediaPageFilter = <Page extends { photos: { id: string }[] }>(
  deletedIds: ReadonlySet<string>,
) => {
  const filtered = new WeakMap<Page, Page>();
  return (page: Page) => {
    const existing = filtered.get(page);
    if (existing) { return existing; }
    const photos = filterDeletedMedia(page.photos, deletedIds);
    const result = photos === page.photos ? page : { ...page, photos };
    filtered.set(page, result);
    return result;
  };
};

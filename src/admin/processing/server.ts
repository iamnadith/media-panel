import { getStorageUploadUrlsNoStore } from '@/platforms/storage/cache';
import { getFileNamePartsFromStorageUrl, type StorageListResponse } from '@/platforms/storage';
import { getAllMediaStorageReferences } from '@/media/query';
import { unstable_cache } from 'next/cache';

const GENERATED_MEDIA_SUFFIX_REGEX =
  /-(sm|md|lg|poster|preview|stream|subtitles(?:\.[a-z0-9_-]+)?)$/i;
const STORAGE_DETECTION_TIMEOUT_MS = 1500;

const withFallbackTimeout = async <T>(
  promise: Promise<T>,
  fallback: T,
  label: string,
) => {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>(resolve => {
        timeout = setTimeout(() => {
          console.warn(`${label} timed out; returning fallback result`);
          resolve(fallback);
        }, STORAGE_DETECTION_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }
};

export const getUnregisteredStorageUploads = async () => {
  const [detectedUploads, knownMediaReferences] = await Promise.all([
    withFallbackTimeout(getStorageUploadUrlsNoStore(), [], 'Storage upload detection'),
    getAllMediaStorageReferences().catch(() => []),
  ]);

  const knownMediaKeys = new Set<string>();
  knownMediaReferences.forEach(reference => {
    [reference.url, reference.posterUrl, reference.previewUrl]
      .filter(Boolean)
      .forEach(url => {
        knownMediaKeys.add(url as string);
        const { fileNameBase } = getFileNamePartsFromStorageUrl(url as string);
        if (fileNameBase) {
          knownMediaKeys.add(`base:${fileNameBase.toLowerCase()}`);
        }
      });
  });

  return detectedUploads.filter(upload => {
    const { fileNameBase } = getFileNamePartsFromStorageUrl(upload.url);
    if (!fileNameBase) { return false; }
    if (GENERATED_MEDIA_SUFFIX_REGEX.test(fileNameBase)) { return false; }
    const baseKey = `base:${fileNameBase.toLowerCase()}`;
    if (knownMediaKeys.has(upload.url) || knownMediaKeys.has(baseKey)) {
      return false;
    }
    return true;
  }) satisfies StorageListResponse;
};

export const getUnregisteredStorageUploadsCached = unstable_cache(
  () => getUnregisteredStorageUploads(),
  ['unregistered-storage-uploads'],
  { revalidate: 10 },
);

export const getUnregisteredStorageUploadsCountCached = unstable_cache(
  () => getUnregisteredStorageUploads().then(uploads => uploads.length),
  ['unregistered-storage-uploads-count'],
  { revalidate: 3 },
);

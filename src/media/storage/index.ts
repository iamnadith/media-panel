import {
  generateMediaStorageId,
  getFileNamePartsFromStorageUrl,
  getCurrentStorageUrlsForPrefix,
  sanitizeStorageFileNameBase,
  uploadFileFromClient,
} from '@/platforms/storage';
import type { OnUploadProgressCallback } from '@/platforms/storage/types';
import { MediaType, isVideoMedia, type Media } from '..';
import { getTestOptimizedMediaUrl } from './image-url';

export {
  getOptimizedMediaFileMeta,
  getOptimizedUrlsFromMediaUrl,
  getOptimizedMediaUrl,
  getOptimizedMediaUrlForManipulation,
} from './image-url';

const PREFIX_POSTER = 'poster';
const PREFIX_PREVIEW = 'preview';

const EXTENSION_DEFAULT = 'jpg';

export const isUploadPathnameValid = (pathname?: string) =>
  pathname?.match(/^[a-z0-9][a-z0-9._@-]*\.[a-z0-9]{1,8}$/i);

const normalizeUploadExtension = (value?: string) => {
  const normalized = value?.trim().replace(/^\.+/, '').toLowerCase();
  return normalized?.match(/^[a-z0-9]{1,8}$/)
    ? normalized
    : undefined;
};

const normalizeUploadBase = (value?: string, fallback?: string) => {
  const sanitized = sanitizeStorageFileNameBase(
    value,
    fallback,
    { preserveCase: true },
  );
  const normalized = sanitized
    .replace(/^[^a-z0-9]+/i, '')
    .replace(/[^a-z0-9._@-]+/gi, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/[-._@]+$/g, '')
    .slice(0, 120);
  return normalized.match(/^[a-z0-9]/i)
    ? normalized
    : (fallback ?? generateMediaStorageId());
};

export const generateRandomFileNameForMedia = (_mediaType: MediaType) =>
  generateMediaStorageId();

export const generateRandomFileNameForImage = () =>
  generateRandomFileNameForMedia('photo');

export const generateRandomFileNameForVideo = () =>
  generateRandomFileNameForMedia('video');

export const getStorageMediaUrls = () =>
  getCurrentStorageUrlsForPrefix('');

export const uploadMediaFromClient = (
  file: File | Blob,
  {
    extension = EXTENSION_DEFAULT,
    mediaType = 'photo',
    originalFileName,
    abortSignal,
    onUploadProgress,
  }: {
    extension?: string
    mediaType?: MediaType
    originalFileName?: string
    abortSignal?: AbortSignal
    onUploadProgress?: OnUploadProgressCallback
  } = {},
) => {
  const generatedFallbackBase = generateMediaStorageId();
  const normalizedOriginalBase = normalizeUploadBase(
    originalFileName?.replace(/\.[^/.]+$/, ''),
    generatedFallbackBase,
  );
  const extensionFromOriginal = normalizeUploadExtension(
    originalFileName?.includes('.')
      ? originalFileName.split('.').pop()
      : undefined,
  );
  const normalizedExtension = normalizeUploadExtension(extension);
  const extensionToUse =
    normalizedExtension ||
    extensionFromOriginal ||
    (mediaType === 'photo' ? EXTENSION_DEFAULT : 'mp4');
  const uploadBase = isUploadPathnameValid(
    `${normalizedOriginalBase}.${extensionToUse}`,
  )
    ? normalizedOriginalBase
    : generatedFallbackBase;
  return uploadFileFromClient(
    file,
    uploadBase,
    extensionToUse,
    // Commit the sanitized filename directly at the bucket root. Do not add
    // an upload ID or any generated suffix to the user's filename.
    { addRandomSuffix: false, abortSignal, onUploadProgress },
  ).then(url => ({
    url,
    mediaType,
    extension: extensionToUse,
    originalFileName,
  }));
};

export const uploadImageFromClient = (
  file: File | Blob,
  extension = EXTENSION_DEFAULT,
) =>
  uploadMediaFromClient(file, { extension, mediaType: 'photo' })
    .then(({ url }) => url);

export const doesMediaUrlHaveOptimizedFiles = async (
  url: string,
  mediaType: MediaType = 'photo',
) => mediaType === 'video'
  ? true
  : fetch(getTestOptimizedMediaUrl(url)).then(res => res.ok);

export const doAllMediaHaveOptimizedFiles = async (photos: Media[]) =>
  Promise.all(photos
    .filter(photo => !isVideoMedia(photo))
    .map(({ url }) => fetch(getTestOptimizedMediaUrl(url))))
    .then(urls => urls.every(url => url.ok))
    .catch(() => false);

export const getStorageUrlsForMedia = async ({ url }: Media) => {
  const getSortScoreForUrl = (url: string) => {
    const {
      fileName,
      fileNameBase,
    } = getFileNamePartsFromStorageUrl(url);
    if (fileNameBase.endsWith('-sm')) { return 1; }
    if (fileNameBase.endsWith('-md')) { return 2; }
    if (fileNameBase.endsWith('-lg')) { return 3; }
    if (fileNameBase.endsWith(`-${PREFIX_POSTER}`)) { return 4; }
    if (fileNameBase.endsWith(`-${PREFIX_PREVIEW}`)) { return 5; }
    if (/-subtitles\.[a-z0-9_-]+\.vtt$/i.test(fileName)) { return 6; }
    if (/-subtitles\.vtt$/i.test(fileName)) { return 7; }
    if (/-subtitles\.json$/i.test(fileName)) { return 8; }
    return 0;
  };

  const { fileNameBase } = getFileNamePartsFromStorageUrl(url);

  return getCurrentStorageUrlsForPrefix(fileNameBase).then(urls =>
    urls.sort((a, b) => getSortScoreForUrl(a.url) - getSortScoreForUrl(b.url)),
  );
};

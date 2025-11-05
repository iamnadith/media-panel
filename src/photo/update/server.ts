import { Photo, PhotoDbInsert } from '..';
import { getFileNamePartsFromStorageUrl } from '@/platforms/storage';
import { doesPhotoUrlHaveOptimizedFiles } from '../storage';

const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'webm', 'mkv']);

const resolveExtension = (photo: Photo | PhotoDbInsert) => {
  if (typeof photo.extension === 'string' && photo.extension.length > 0) {
    return photo.extension.toLowerCase();
  }
  const { fileExtension } = getFileNamePartsFromStorageUrl(photo.url);
  return fileExtension?.toLowerCase();
};

// Used to anonymize storage/create optimized files if necessary
// by re-running convertUploadToPhoto (image upload transfer logic)
export const shouldBackfillPhotoStorage = async (
  photo: Photo | PhotoDbInsert,
) => {
  const extension = resolveExtension(photo);
  const isVideo = photo.mediaType === 'video' ||
    (extension ? VIDEO_EXTENSIONS.has(extension) : false);

  if (photo.url.includes(photo.id)) {
    return true;
  }
  if (isVideo && !photo.posterUrl) {
    return true;
  }
  if (isVideo && (!photo.previewUrl || photo.transcodeStatus !== 'ready')) {
    return true;
  }
  if (isVideo && /\/upload-/.test(photo.url)) {
    return true;
  }
  if (isVideo && photo.mediaType !== 'video') {
    return true;
  }

  return !await doesPhotoUrlHaveOptimizedFiles(
    photo.url,
    isVideo ? 'video' : photo.mediaType,
  );
};

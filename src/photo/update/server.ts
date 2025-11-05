import { Photo, PhotoDbInsert } from '..';
import { doesPhotoUrlHaveOptimizedFiles } from '../storage';

// Used to anonymize storage/create optimized files if necessary
// by re-running convertUploadToPhoto (image upload transfer logic)
export const shouldBackfillPhotoStorage = async (
  photo: Photo | PhotoDbInsert,
) =>
  photo.url.includes(photo.id) ||
  (!photo.posterUrl && photo.mediaType === 'video') ||
  (photo.mediaType === 'video' && (!photo.previewUrl || photo.transcodeStatus !== 'ready')) ||
  (photo.mediaType === 'video' && /\/upload-/.test(photo.url)) ||
  !await doesPhotoUrlHaveOptimizedFiles(photo.url, photo.mediaType);

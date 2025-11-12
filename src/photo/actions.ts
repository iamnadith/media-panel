'use server';

import {
  insertPhoto,
  deletePhoto,
  deletePhotoTagGlobally,
  updatePhoto,
  renamePhotoTagGlobally,
  getPhoto,
  getPhotos,
  addTagsToPhotos,
  getUniqueTags,
  deletePhotoRecipeGlobally,
  renamePhotoRecipeGlobally,
  getPhotosNeedingRecipeTitleCount,
  updateColorDataForPhoto,
  getColorDataForPhotos,
  getPhotoByStorageUrl,
  getPhotosByStorageUrl,
  getPhotoByFileNameBase,
} from '@/photo/query';
import { PhotoQueryOptions, areOptionsSensitive } from '@/db';
import {
  FIELDS_TO_NOT_OVERWRITE_WITH_NULL_DATA_ON_SYNC,
  PhotoFormData,
  convertPhotoToFormData,
} from './form';
import { redirect } from 'next/navigation';
import { deleteFile } from '@/platforms/storage';
import {
  getPhotosCached,
  revalidateAdminPaths,
  revalidateAllKeysAndPaths,
  revalidatePhoto,
  revalidatePhotosKey,
  revalidateRecipesKey,
  revalidateTagsKey,
} from '@/photo/cache';
import {
  PATH_ADMIN_PHOTOS,
  PATH_ADMIN_RECIPES,
  PATH_ADMIN_TAGS,
  PATH_ROOT,
  pathForPhoto,
  pathForTag,
} from '@/app/path';
import {
  blurImageFromUrl,
  convertFormDataToPhotoDbInsertAndLookupRecipeTitle,
  deletePhotoAndFiles,
  extractImageDataFromBlobPath,
  propagateRecipeTitleIfNecessary,
} from './server';
import { TAG_FAVS, Tags, isPhotoFav, isTagFavs, isTagPrivate } from '@/tag';
import {
  convertPhotoToPhotoDbInsert,
  MediaType,
  Photo,
  PhotoDbInsert,
  normalizeTitle,
  stripUploadPrefix,
} from '.';
import { runAuthenticatedAdminServerAction } from '@/auth/server';
import { AiImageQuery, getAiImageQuery, getAiTextFieldsToGenerate } from './ai';
import { streamOpenAiImageQuery } from '@/platforms/openai';
import {
  AI_TEXT_AUTO_GENERATED_FIELDS,
  AI_CONTENT_GENERATION_ENABLED,
  BLUR_ENABLED,
  TRANSCODE_VIDEOS_ON_ADD,
} from '@/app/config';
import { generateAiImageQueries } from './ai/server';
import { createStreamableValue } from '@ai-sdk/rsc';
import {
  convertUploadToMedia,
  type ConvertUploadToMediaResult,
} from './storage/server';
import { UrlAddStatus } from '@/admin/AdminUploadsClient';
import { convertStringToArray } from '@/utility/string';
import { after } from 'next/server';
import {
  getColorFieldsForImageUrl,
  getColorFieldsForPhotoDbInsert,
} from '@/photo/color/server';
import { shouldBackfillPhotoStorage } from './update/server';
import { getAlbumTitlesFromFormData } from '@/album/form';
import {
  addAlbumTitlesToPhoto,
  createAlbumsAndGetIds,
  upgradeTagToAlbum,
} from '@/album/server';
import { addPhotoAlbumIds, getAlbumTitlesForPhoto } from '@/album/query';
import {
  getStorageUrlsForPrefix,
  sanitizeStorageFileNameBase,
  getFileNamePartsFromStorageUrl,
  putFile,
} from '@/platforms/storage';
import { addSubtitleLanguage, deleteSubtitleLanguage, getSubtitleLanguages } from '@/subtitle/query';
import { copyFile } from '@/platforms/storage';
import { storeUploadedSubtitles } from './storage/server';

const VIDEO_FILE_EXTENSIONS = ['mp4', 'mov', 'webm', 'mkv'] as const;
const VIDEO_EXTENSION_SET = new Set<string>(VIDEO_FILE_EXTENSIONS);

const deriveTitleFromOriginalFileName = (fileName?: string | null) =>
  fileName
    ?.replace(/\.[^/.]+$/, '')
    .replace(new RegExp(`^${'upload'}-+`, 'i'), '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const applyConvertedMediaToPhoto = (
  photo: PhotoDbInsert,
  converted: ConvertUploadToMediaResult,
) => {
  photo.url = converted.url;
  photo.mediaType = converted.mediaType;
  photo.posterUrl = converted.posterUrl;
  photo.previewUrl = converted.previewUrl;
  photo.durationSeconds = converted.durationSeconds;
  photo.frameRate = converted.frameRate;
  photo.mediaWidth = converted.mediaWidth;
  photo.mediaHeight = converted.mediaHeight;
  photo.transcodeStatus = converted.transcodeStatus;
  photo.transcodeError = converted.transcodeError;
  if (converted.mediaType === 'photo') {
    photo.transcodeStatus = undefined;
    photo.transcodeError = undefined;
    photo.posterUrl = undefined;
    photo.previewUrl = undefined;
    photo.durationSeconds = undefined;
    photo.frameRate = undefined;
    photo.mediaWidth = undefined;
    photo.mediaHeight = undefined;
  }
  if (
    converted.mediaType === 'video' &&
    converted.mediaWidth &&
    converted.mediaHeight
  ) {
    photo.aspectRatio = converted.mediaWidth / converted.mediaHeight;
    photo.blurData = undefined;
  }
};

// Private actions

export const createPhotoAction = async (formData: FormData) =>
  runAuthenticatedAdminServerAction(async () => {
    const shouldStripGpsData = formData.get('shouldStripGpsData') === 'true';
    const originalFileNameFromForm =
      formData.get('uploadOriginalFileName')?.toString();
    const originalTitleFromFileName =
      deriveTitleFromOriginalFileName(originalFileNameFromForm);

    const photo =
      await convertFormDataToPhotoDbInsertAndLookupRecipeTitle(formData);

    if (!photo.title && originalTitleFromFileName) {
      photo.title = originalTitleFromFileName;
    }
    const normalizedTitle = normalizeTitle(photo.title);
    photo.title = normalizedTitle ?? photo.title ?? undefined;

    const albumTitles = getAlbumTitlesFromFormData(formData);

    const extensionLower = photo.extension?.toLowerCase();
    const mediaTypeForUpload = extensionLower &&
      VIDEO_EXTENSION_SET.has(extensionLower)
      ? 'video'
      : photo.mediaType;
    const convertedMedia = await convertUploadToMedia({
      uploadUrl: photo.url,
      shouldStripGpsData,
      originalFileName: originalFileNameFromForm,
      mediaType: mediaTypeForUpload,
    });
    
    if (convertedMedia?.url) {
      applyConvertedMediaToPhoto(photo, convertedMedia);
      await insertPhoto(photo);
      await addAlbumTitlesToPhoto(albumTitles, photo.id, false);
      await propagateRecipeTitleIfNecessary(formData, photo);
      revalidateAllKeysAndPaths();
      redirect(PATH_ADMIN_PHOTOS);
    }
  });

export const checkUploadConflictAction = async ({
  originalFileName,
  mediaType,
  extension,
}: {
  originalFileName?: string
  mediaType?: MediaType
  extension?: string
}) =>
  runAuthenticatedAdminServerAction(async () => {
    if (!originalFileName || mediaType !== 'video') {
      return {
        exists: false,
      };
    }

    const baseFromOriginal = sanitizeStorageFileNameBase(
      originalFileName.replace(/\.[^/.]+$/, ''),
    );
    if (!baseFromOriginal) {
      return {
        exists: false,
      };
    }

    const extensionLower = (
      extension ||
      originalFileName.split('.').pop() ||
      'mp4'
    ).toLowerCase();
    const candidateFileName = `${baseFromOriginal}.${extensionLower}`;

    const finalUrls =
      await getStorageUrlsForPrefix(baseFromOriginal).catch(() => []);
    const uploadUrls =
      await getStorageUrlsForPrefix(`upload-${baseFromOriginal}`).catch(() => []);

    const findExistingMatch = async () => {
      const combined = [...finalUrls, ...uploadUrls];
      const exactMatch = combined.find(item =>
        item.fileName.toLowerCase() === candidateFileName,
      );
      if (exactMatch) { return exactMatch; }

      for (const item of finalUrls) {
        const photos = await getPhotosByStorageUrl(item.url);
        if (photos.length > 0) {
          return item;
        }
      }
      return undefined;
    };

    const existingItem = await findExistingMatch();

    let existingPhotoId: string | undefined;
    let existingPosterUrl: string | undefined;
    let existingPreviewUrl: string | undefined;
    let existingUrl: string | undefined;
    if (existingItem?.url) {
      const existingPhotos = await getPhotosByStorageUrl(existingItem.url);
      if (existingPhotos.length > 0) {
        const [existingPhoto] = existingPhotos;
        existingPhotoId = existingPhoto.id;
        existingPosterUrl = existingPhoto.posterUrl;
        existingPreviewUrl = existingPhoto.previewUrl;
        existingUrl = existingPhoto.url;
      } else {
        existingUrl = existingItem.url;
      }
    }

    if (!existingPhotoId) {
      const photoByBase = await getPhotoByFileNameBase(baseFromOriginal);
      if (photoByBase) {
        existingPhotoId = photoByBase.id;
        existingPosterUrl = photoByBase.posterUrl;
        existingPreviewUrl = photoByBase.previewUrl;
        existingUrl = photoByBase.url;
      }
    }

    const exists = Boolean(existingItem) || Boolean(existingPhotoId);

    return {
      exists,
      existingUrl,
      existingFileName: existingItem?.fileName,
      existingPhotoId,
      existingPosterUrl,
      existingPreviewUrl,
    };
  });

// Helper function for:
// - addUploadAction
// - addUploadsAction
const addUpload = async ({
  url,
  title: _title,
  originalFileName,
  albumIds = [],
  tags: _tags,
  favorite,
  hidden,
  excludeFromFeeds,
  takenAtLocal,
  takenAtNaiveLocal,
  uniqueTags: _uniqueTags,
  preferredFileNameBase,
  overwritePhotoId,
  overwriteTargetUrls,
  onStreamUpdate,
  onFinish,
  shouldRevalidateAllKeysAndPaths,
}: {
  url: string
  title?: string
  originalFileName?: string
  albumIds?: string[]
  tags?: string
  favorite?: string
  hidden?: string
  excludeFromFeeds?: string
  takenAtLocal: string
  takenAtNaiveLocal: string
  uniqueTags?: Tags
  preferredFileNameBase?: string
  overwritePhotoId?: string
  overwriteTargetUrls?: {
    url: string
    posterUrl?: string
    previewUrl?: string
  }
  onStreamUpdate?: (
    statusMessage: string,
    status?: UrlAddStatus['status'],
  ) => void
  onFinish?: (url: string) => void
  shouldRevalidateAllKeysAndPaths?: boolean
}) => {
  const {
    formDataFromExif,
    imageResizedBase64,
    shouldStripGpsData,
    fileBytes,
  } = await extractImageDataFromBlobPath(url, {
    includeInitialPhotoFields: true,
    generateBlurData: BLUR_ENABLED,
    generateResizedImage: AI_CONTENT_GENERATION_ENABLED,
  });

  if (formDataFromExif) {
    const extensionLower = formDataFromExif.extension?.toLowerCase();
    const isVideoUpload = extensionLower
      ? VIDEO_EXTENSION_SET.has(extensionLower)
      : false;
    const resolvedOriginalFileName = originalFileName
      ?? (typeof formDataFromExif.uploadOriginalFileName === 'string'
        ? formDataFromExif.uploadOriginalFileName
        : undefined);
    const derivedBaseFromOriginal = resolvedOriginalFileName
      ? sanitizeStorageFileNameBase(
        resolvedOriginalFileName.replace(/\.[^/.]+$/, ''),
      )
      : undefined;
    const overwriteExistingPhoto =
      (overwritePhotoId
        ? await getPhoto(overwritePhotoId, true)
        : undefined) ??
      (derivedBaseFromOriginal
        ? await getPhotoByFileNameBase(derivedBaseFromOriginal)
        : undefined);
    const overwriteTargetFromArgs =
      overwriteTargetUrls?.url
        ? getFileNamePartsFromStorageUrl(overwriteTargetUrls.url)
        : undefined;
    const preferredFileNameBase = overwriteExistingPhoto
      ? getFileNamePartsFromStorageUrl(overwriteExistingPhoto.url).fileNameBase
      : overwriteTargetFromArgs?.fileNameBase ?? derivedBaseFromOriginal;
    const originalTitleFromFileName =
      deriveTitleFromOriginalFileName(resolvedOriginalFileName);

    const title = _title || formDataFromExif.title;
    const caption = formDataFromExif.caption;
    const tags = _tags || formDataFromExif.tags;

    const uniqueTags = _uniqueTags || await getUniqueTags();

    let aiTitle: string | undefined;
    let aiCaption: string | undefined;
    let aiTags: string | undefined;
    let semantic: string | undefined;

    if (AI_CONTENT_GENERATION_ENABLED && !isVideoUpload) {
      onStreamUpdate?.('Generating AI text');
      const aiGenerated = await generateAiImageQueries({
        imageBase64: imageResizedBase64,
        textFieldsToGenerate: getAiTextFieldsToGenerate(
          AI_TEXT_AUTO_GENERATED_FIELDS,
          Boolean(title),
          Boolean(caption),
          Boolean(tags),
        ),
        existingTitle: title,
        uniqueTags,
      });
      aiTitle = aiGenerated.title;
      aiCaption = aiGenerated.caption;
      aiTags = aiGenerated.tags;
      semantic = aiGenerated.semantic;
    }

    const form: Partial<PhotoFormData> = {
      ...formDataFromExif,
      mediaType: isVideoUpload ? 'video' : 'photo',
      title: title || aiTitle || originalTitleFromFileName,
      caption: caption || aiCaption,
      tags: tags || aiTags,
      excludeFromFeeds,
      hidden,
      favorite,
      semanticDescription: semantic,
      takenAt: formDataFromExif.takenAt || takenAtLocal,
      takenAtNaive: formDataFromExif.takenAtNaive || takenAtNaiveLocal,
    };
    const normalizedFormTitle = normalizeTitle(form.title);
    form.title = normalizedFormTitle ?? form.title;

    onStreamUpdate?.('Transferring to photo storage');

    const convertedMedia = await convertUploadToMedia({
      uploadUrl: url,
      fileBytes,
      shouldStripGpsData,
      originalFileName: resolvedOriginalFileName,
      mediaType: isVideoUpload ? 'video' : 'photo',
      // Defer transcode during Add when configured
      deferTranscode: isVideoUpload ? !TRANSCODE_VIDEOS_ON_ADD : false,
      overwriteTarget: overwriteExistingPhoto
        ? {
          url: overwriteExistingPhoto.url,
          posterUrl: overwriteExistingPhoto.posterUrl,
          previewUrl: overwriteExistingPhoto.previewUrl,
        }
        : overwriteTargetUrls,
      preferredFileNameBase: (overwriteExistingPhoto || overwriteTargetUrls)
        ? (preferredFileNameBase ?? derivedBaseFromOriginal ?? overwriteTargetFromArgs?.fileNameBase)
        : undefined,
    });
    if (convertedMedia?.url) {
      const matchingPhotosMap = new Map<string, Photo>();
      if (overwriteExistingPhoto) {
        matchingPhotosMap.set(overwriteExistingPhoto.id, overwriteExistingPhoto);
      }
      const photosByUrl = await getPhotosByStorageUrl(convertedMedia.url);
      photosByUrl.forEach(photo => {
        matchingPhotosMap.set(photo.id, photo);
      });
      const [existingPhoto, ...duplicatePhotos] =
        Array.from(matchingPhotosMap.values());
      const isUpdatingExisting = Boolean(existingPhoto);
      const subheadFinal = isUpdatingExisting
        ? 'Updating existing media'
        : 'Adding to database';
      onStreamUpdate?.(subheadFinal);
      const photo =
        await convertFormDataToPhotoDbInsertAndLookupRecipeTitle(form);
      applyConvertedMediaToPhoto(photo, convertedMedia);
      if (existingPhoto) {
        photo.id = existingPhoto.id;
        photo.priorityOrder = photo.priorityOrder ?? existingPhoto.priorityOrder ?? undefined;
        if (!photo.tags && existingPhoto.tags?.length) {
          photo.tags = existingPhoto.tags;
        }
        await updatePhoto(photo);
      } else {
        await insertPhoto(photo);
      }
      if (duplicatePhotos.length > 0) {
        await Promise.all(
          duplicatePhotos.map(({ id }) => deletePhoto(id)),
        );
      }
      if (albumIds.length > 0) {
        await addPhotoAlbumIds([photo.id], albumIds);
      }
      if (shouldRevalidateAllKeysAndPaths) {
        after(revalidateAllKeysAndPaths);
      }
      onFinish?.(url);
      // Re-submit with updated url
      onStreamUpdate?.(subheadFinal, 'added');
    }
  }
};

export const addUploadAction = async (args: Parameters<typeof addUpload>[0]) =>
  runAuthenticatedAdminServerAction(() => addUpload(args));

export const addUploadsAction = async ({
  uploadUrls,
  uploadTitles,
  uploadOriginalFileNames,
  shouldRevalidateAllKeysAndPaths = true,
  albumTitles,
  tags,
  favorite,
  hidden,
  excludeFromFeeds,
  takenAtLocal,
  takenAtNaiveLocal,
  uploadOverwritePhotoIds,
  uploadOverwriteTargetUrls,
  uploadPreferredFileNameBases,
}: Omit<
  Parameters<typeof addUpload>[0],
  'url' | 'onStreamUpdate' | 'onFinish' | 'albumIds' | 'originalFileName'
> & {
  uploadUrls: string[]
  uploadTitles: string[]
  uploadOriginalFileNames?: (string | undefined)[]
  shouldRevalidateAllKeysAndPaths?: boolean
  albumTitles?: string[]
  uploadOverwritePhotoIds?: (string | undefined)[]
  uploadOverwriteTargetUrls?: ({
    url: string
    posterUrl?: string
    previewUrl?: string
  } | undefined)[]
  uploadPreferredFileNameBases?: (string | undefined)[]
}) =>
  runAuthenticatedAdminServerAction(async () => {
    const PROGRESS_TASK_COUNT = AI_CONTENT_GENERATION_ENABLED ? 5 : 4;

    const addedUploadUrls: string[] = [];
    let currentUploadUrl = '';
    let progress = 0;

    const stream = createStreamableValue<Omit<UrlAddStatus, 'fileName'>>();

    const streamUpdate = (
      statusMessage: string,
      status: UrlAddStatus['status'] = 'adding',
    ) =>
      stream.update({
        url: currentUploadUrl,
        status,
        statusMessage,
        progress: ++progress / PROGRESS_TASK_COUNT,
      });

    const uniqueTags = await getUniqueTags();

    const albumIds = albumTitles
      ? await createAlbumsAndGetIds(albumTitles)
      : [];

    (async () => {
      try {
        for (const [index, url] of uploadUrls.entries()) {
          currentUploadUrl = url;
          progress = 0;
          const title = uploadTitles[index];
          const originalFileName = uploadOriginalFileNames?.[index];
          const overwritePhotoId = uploadOverwritePhotoIds?.[index];
          const overwriteTargetUrls = uploadOverwriteTargetUrls?.[index];
          const preferredFileNameBase = uploadPreferredFileNameBases?.[index];
          streamUpdate('Parsing EXIF data');

          await addUpload({
            url,
            title,
            originalFileName,
            albumIds,
            tags,
            favorite,
            hidden,
            excludeFromFeeds,
            takenAtLocal,
            takenAtNaiveLocal,
            uniqueTags,
            preferredFileNameBase,
            overwritePhotoId,
            overwriteTargetUrls,
            onStreamUpdate: streamUpdate,
            onFinish: () => {
              addedUploadUrls.push(url);
            },
          });
        };
      } catch (error: any) {
        // eslint-disable-next-line max-len
        stream.error(`${error.message} (${addedUploadUrls.length} of ${uploadUrls.length} photos successfully added)`);
      }
      stream.done();
    })();

    if (shouldRevalidateAllKeysAndPaths) {
      after(revalidateAllKeysAndPaths);
    }

    return stream.value;
  });

export const updatePhotoAction = async (formData: FormData) =>
  runAuthenticatedAdminServerAction(async () => {
    const originalFileNameFromForm =
      formData.get('uploadOriginalFileName')?.toString();
    const photo =
      await convertFormDataToPhotoDbInsertAndLookupRecipeTitle(formData);

    const normalizedUpdatedTitle = normalizeTitle(photo.title);
    photo.title = normalizedUpdatedTitle ?? photo.title ?? undefined;

    const albumTitles = getAlbumTitlesFromFormData(formData);
    await addAlbumTitlesToPhoto(albumTitles, photo.id);
   
    let urlToDelete: string | undefined;
    if (await shouldBackfillPhotoStorage(photo)) {
      const extensionLower = photo.extension?.toLowerCase();
      const mediaTypeForBackfill = extensionLower &&
        VIDEO_EXTENSION_SET.has(extensionLower)
        ? 'video'
        : photo.mediaType;
      // Preserve original filename base during backfill/sync to avoid duplicates
      const preferredFileNameBaseForBackfill = sanitizeStorageFileNameBase(
        (originalFileNameFromForm?.replace(/\.[^/.]+$/, '') ||
          stripUploadPrefix(getFileNamePartsFromStorageUrl(photo.url).fileNameBase) ||
          ''),
      );
      const convertedMedia = await convertUploadToMedia({
        uploadUrl: photo.url,
        shouldDeleteOrigin: false,
        mediaType: mediaTypeForBackfill,
        originalFileName: originalFileNameFromForm,
        // Overwrite the current file instead of generating a new suffixed one
        overwriteTarget: {
          url: photo.url,
          posterUrl: photo.posterUrl,
          previewUrl: photo.previewUrl,
        },
        preferredFileNameBase: preferredFileNameBaseForBackfill,
      });
      if (convertedMedia?.url) {
        if (convertedMedia.url !== photo.url) {
          urlToDelete = photo.url;
        }
        applyConvertedMediaToPhoto(photo, convertedMedia);
      }
    }

    await updatePhoto(photo)
      .then(async () => {
        if (urlToDelete) {
          await deleteFile(urlToDelete);
        }
        await propagateRecipeTitleIfNecessary(formData, photo);
      });

    revalidateAllKeysAndPaths();

    redirect(PATH_ADMIN_PHOTOS);
  });

export const updatePhotoQuickMetaAction = async ({
  photoId,
  title,
  tags,
  albumTitles,
}: {
  photoId: string
  title?: string
  tags?: string
  albumTitles?: string
}) =>
  runAuthenticatedAdminServerAction(async () => {
    const photo = await getPhoto(photoId, true);
    if (!photo) {
      return {
        success: false,
        error: 'Photo not found',
      } as const;
    }

    photo.title = normalizeTitle(photo.title) ?? photo.title ?? undefined;

    const trimmedTitle = title?.trim() ?? '';
    const normalizedInputTitle =
      title !== undefined
        ? normalizeTitle(trimmedTitle) ?? ''
        : undefined;
    const existingTitleForComparison = photo.title?.trim() ?? '';
    const hasTitleChange =
      title !== undefined &&
      existingTitleForComparison !== (normalizedInputTitle ?? existingTitleForComparison);
    if (hasTitleChange) {
      photo.title = normalizedInputTitle && normalizedInputTitle.length > 0
        ? normalizedInputTitle
        : undefined;
    }

    let hasTagsChange = false;
    if (tags !== undefined) {
      const parsedTags = convertStringToArray(tags) ?? [];
      const normalizedTags = Array.from(
        new Set(parsedTags.map(tag => tag.trim()).filter(Boolean)),
      );
      const reservedTags = photo.tags.filter(tag =>
        isTagFavs(tag) || isTagPrivate(tag),
      );
      const mergedTags = [
        ...reservedTags,
        ...normalizedTags.filter(tag => !reservedTags.includes(tag)),
      ];
      const existingTags = photo.tags ?? [];
      hasTagsChange = existingTags.length !== mergedTags.length ||
        existingTags.some((tag, index) => tag !== mergedTags[index]);
      if (hasTagsChange) {
        photo.tags = mergedTags;
      }
    }

    let hasAlbumsChange = false;
    let dedupedAlbumTitles: string[] = [];
    if (albumTitles !== undefined) {
      const rawAlbumTitles = convertStringToArray(albumTitles, false) ?? [];
      const seen = new Set<string>();
      const normalize = (value: string) => value.trim().toLocaleLowerCase();
      dedupedAlbumTitles = rawAlbumTitles.reduce<string[]>((acc, title) => {
        const trimmedTitle = title.trim();
        if (!trimmedTitle) { return acc; }
        const normalized = normalize(trimmedTitle);
        if (seen.has(normalized)) { return acc; }
        seen.add(normalized);
        acc.push(trimmedTitle);
        return acc;
      }, []);
      const existingAlbumTitles = await getAlbumTitlesForPhoto(photoId);
      const existingNormalized = new Set(
        existingAlbumTitles.map(value => normalize(value)),
      );
      hasAlbumsChange =
        existingNormalized.size !== seen.size ||
        Array.from(existingNormalized).some(value => !seen.has(value));
      if (hasAlbumsChange) {
        await addAlbumTitlesToPhoto(dedupedAlbumTitles, photoId);
      }
    }

    if (!hasTitleChange && !hasTagsChange && !hasAlbumsChange) {
      return {
        success: true,
        updated: false,
      } as const;
    }

    if (hasTitleChange || hasTagsChange) {
      await updatePhoto(convertPhotoToPhotoDbInsert(photo));
    }
    revalidatePhoto(photoId);

    return {
      success: true,
      updated: true,
    } as const;
  });

export const tagMultiplePhotosAction = async (
  tags: string,
  photoIds: string[],
) =>
  runAuthenticatedAdminServerAction(async () => {
    await addTagsToPhotos(
      convertStringToArray(tags, false) ?? [],
      photoIds,
    );
    revalidateAllKeysAndPaths();
  });

export const toggleFavoritePhotoAction = async (
  photoId: string,
  shouldRedirect?: boolean,
) =>
  runAuthenticatedAdminServerAction(async () => {
    const photo = await getPhoto(photoId);
    if (photo) {
      const { tags } = photo;
      photo.tags = isPhotoFav(photo)
        ? tags.filter(tag => !isTagFavs(tag))
        : [...tags, TAG_FAVS];
      await updatePhoto(convertPhotoToPhotoDbInsert(photo));
      revalidateAllKeysAndPaths();
      if (shouldRedirect) {
        redirect(pathForPhoto({ photo: photoId }));
      }
    }
  });

export const togglePrivatePhotoAction = async (
  photoId: string,
  redirectPath?: string,
) =>
  runAuthenticatedAdminServerAction(async () => {
    const photo = await getPhoto(photoId, true);
    if (photo) {
      photo.hidden = !photo.hidden;
      await updatePhoto(convertPhotoToPhotoDbInsert(photo));
      revalidateAllKeysAndPaths();
    }
    if (redirectPath) { redirect(redirectPath); }
  });

export const deletePhotosAction = async (photoIds: string[]) =>
  runAuthenticatedAdminServerAction(async () => {
    for (const photoId of photoIds) {
      const photo = await getPhoto(photoId, true);
      if (photo) {
        await deletePhotoAndFiles(photoId, photo.url);
      }
    }
    revalidateAllKeysAndPaths();
  });

export const deletePhotoAction = async (
  photoId: string,
  photoUrl: string,
  shouldRedirect?: boolean,
) =>
  runAuthenticatedAdminServerAction(async () => {
    await deletePhotoAndFiles(photoId, photoUrl);
    revalidateAllKeysAndPaths();
    if (shouldRedirect) {
      redirect(PATH_ROOT);
    }
  });

export const deletePhotoTagGloballyFormAction = async (formData: FormData) =>
  runAuthenticatedAdminServerAction(async () => {
    const tag = formData.get('tag') as string;
    await deletePhotoTagGlobally(tag);
    revalidatePhotosKey();
    revalidateAdminPaths();
  });

export const deletePhotoTagGloballyAction = async (
  tag: string,
  currentPath?: string,
) =>
  runAuthenticatedAdminServerAction(async () => {
    await deletePhotoTagGlobally(tag);
    revalidateAllKeysAndPaths();
    if (currentPath === pathForTag(tag)) {
      redirect(PATH_ROOT);
    }
  });

export const renamePhotoTagGloballyAction = async (formData: FormData) =>
  runAuthenticatedAdminServerAction(async () => {
    const tag = formData.get('tag') as string;
    const updatedTag = formData.get('updatedTag') as string;

    if (tag && updatedTag && tag !== updatedTag) {
      await renamePhotoTagGlobally(tag, updatedTag);
      revalidatePhotosKey();
      revalidateTagsKey();
      redirect(PATH_ADMIN_TAGS);
    }
  });

export const upgradeTagToAlbumAction = async (tag: string) =>
  runAuthenticatedAdminServerAction(async () =>
    upgradeTagToAlbum(tag).then(revalidateAllKeysAndPaths),
  );

export const getPhotosNeedingRecipeTitleCountAction = async (
  recipeData: string,
  film: string,
  photoIdToExclude?: string,
) =>
  runAuthenticatedAdminServerAction(async () =>
    await getPhotosNeedingRecipeTitleCount(
      recipeData,
      film,
      photoIdToExclude,
    ),
  );

export const storeColorDataForPhotoAction = async (photoId: string) =>
  runAuthenticatedAdminServerAction(async () => {
    const photo = await getPhoto(photoId, true);
    if (photo) {
      const colorFields = await getColorFieldsForImageUrl(
        photo.url,
        photo.colorData,
      );
      if (colorFields) {
        await updatePhoto(convertPhotoToPhotoDbInsert({
          ...photo,
          ...colorFields,
        }));
      }
      revalidatePhoto(photo.id);
    }
  });

export const recalculateColorDataForAllPhotosAction = async () =>
  runAuthenticatedAdminServerAction(async () => {
    const photos = await getColorDataForPhotos();
    for (const { id, url, colorData: _colorData } of photos) {
      const colorFields = await getColorFieldsForPhotoDbInsert(url, _colorData);
      if (colorFields && colorFields.colorSort) {
        await updateColorDataForPhoto(
          id,
          colorFields.colorData,
          colorFields.colorSort,
        );
      }
    }
  });

export const deletePhotoRecipeGloballyAction = async (formData: FormData) =>
  runAuthenticatedAdminServerAction(async () => {
    const recipe = formData.get('recipe') as string;

    await deletePhotoRecipeGlobally(recipe);

    revalidatePhotosKey();
    revalidateAdminPaths();
  });

export const renamePhotoRecipeGloballyAction = async (formData: FormData) =>
  runAuthenticatedAdminServerAction(async () => {
    const recipe = formData.get('recipe') as string;
    const updatedRecipe = formData.get('updatedRecipe') as string;

    if (recipe && updatedRecipe && recipe !== updatedRecipe) {
      await renamePhotoRecipeGlobally(recipe, updatedRecipe);
      revalidatePhotosKey();
      revalidateRecipesKey();
      redirect(PATH_ADMIN_RECIPES);
    }
  });

export const deleteUploadsAction = async (urls: string[]) =>
  runAuthenticatedAdminServerAction(async () => {
    await Promise.all(urls.map(url => deleteFile(url)));
    if (urls.length > 1) {
      // Only refresh state when deleting multiple uploads
      revalidateAdminPaths();
    }
  });

// Accessed from admin photo edit page
// will not update blur data
export const getExifDataAction = async (
  url: string,
): Promise<Partial<PhotoFormData>> =>
  runAuthenticatedAdminServerAction(async () => {
    const { formDataFromExif } = await extractImageDataFromBlobPath(url);
    if (formDataFromExif) {
      return formDataFromExif;
    } else {
      return {};
    }
  });

// Accessed from admin photo table, will:
// - update EXIF data
// - anonymize storage url if necessary
// - strip GPS data if necessary
// - update blur data (or destroy if blur is disabled)
// - generate AI text data, if enabled, and auto-generated fields are empty
export const syncPhotoAction = async (
  photoId: string, {
    isBatch,
    updateMode,
  }: {
    isBatch?: boolean,
    updateMode?: boolean,
  } = {},
) =>
  runAuthenticatedAdminServerAction(async () => {
    const photo = await getPhoto(photoId ?? '', true);

    if (photo) {
      const {
        formDataFromExif,
        imageResizedBase64,
        shouldStripGpsData,
        fileBytes,
      } = await extractImageDataFromBlobPath(photo.url, {
        includeInitialPhotoFields: false,
        generateBlurData: BLUR_ENABLED,
        generateResizedImage: AI_CONTENT_GENERATION_ENABLED,
        // If in update mode, only update color fields if necessary
        updateColorFields: !(
          updateMode &&
          photo.colorData !== undefined &&
          photo.colorSort !== undefined
        ),
      });

      const uniqueTags = await getUniqueTags();

      let urlToDelete: string | undefined;
      let convertedMediaResult: ConvertUploadToMediaResult | undefined;
      if (formDataFromExif) {
        const extensionLowerFromExif = formDataFromExif.extension?.toLowerCase();
        const extensionLower = extensionLowerFromExif ||
          photo.extension?.toLowerCase();
        const isVideoByExtension = extensionLower
          ? VIDEO_EXTENSION_SET.has(extensionLower)
          : false;
        if (isVideoByExtension) {
          formDataFromExif.mediaType = 'video';
        }
        const inferredMediaType =
          photo.mediaType === 'video' || isVideoByExtension
            ? 'video'
            : photo.mediaType;
        const originalFileNameFromExif =
          typeof formDataFromExif.uploadOriginalFileName === 'string'
            ? formDataFromExif.uploadOriginalFileName
            : undefined;
        const derivedTitleFromOriginalFileName =
          deriveTitleFromOriginalFileName(originalFileNameFromExif);
        const shouldForceVideoRefresh = inferredMediaType === 'video';

        if (
          shouldForceVideoRefresh ||
          await shouldBackfillPhotoStorage(photo) ||
          shouldStripGpsData
        ) {
          // Anonymize storage url on update if necessary by
          // re-running image upload transfer logic
          // Preserve original filename base during sync to avoid creating
          // new suffixed duplicates on each run
          const preferredFileNameBaseForSync = sanitizeStorageFileNameBase(
            (originalFileNameFromExif?.replace(/\.[^/.]+$/, '') ||
              stripUploadPrefix(getFileNamePartsFromStorageUrl(photo.url).fileNameBase) ||
              ''),
          );
          convertedMediaResult = await convertUploadToMedia({
            uploadUrl: photo.url,
            fileBytes,
            shouldStripGpsData,
            shouldDeleteOrigin: false,
            mediaType: inferredMediaType,
            originalFileName: originalFileNameFromExif,
            // Overwrite the current file instead of generating a new suffixed one
            overwriteTarget: {
              url: photo.url,
              posterUrl: photo.posterUrl,
              previewUrl: photo.previewUrl,
            },
            preferredFileNameBase: preferredFileNameBaseForSync,
          });
          if (
            convertedMediaResult?.url &&
            convertedMediaResult.url !== photo.url
          ) {
            urlToDelete = photo.url;
          }
        }

        const {
          title: atTitle,
          caption: aiCaption,
          tags: aiTags,
          semantic: aiSemanticDescription,
        } = await generateAiImageQueries({
          imageBase64: imageResizedBase64,
          textFieldsToGenerate: photo.updateStatus?.isMissingAiTextFields ?? [],
          isBatch,
          uniqueTags,
        });

        const formDataFromPhoto = convertPhotoToFormData(photo);

        // Don't overwrite manually configured meta with null data
        FIELDS_TO_NOT_OVERWRITE_WITH_NULL_DATA_ON_SYNC.forEach(field => {
          if (!formDataFromExif[field] && formDataFromPhoto[field]) {
            delete formDataFromExif[field];
          }
        });

        const existingTitleFromPhoto =
          formDataFromPhoto.title?.trim() ?? '';
        const existingTitleFromExif =
          formDataFromExif.title?.trim() ?? '';
        const derivedTitleNormalized =
          derivedTitleFromOriginalFileName?.toLowerCase();
        const existingTitleNormalized =
          existingTitleFromPhoto.toLowerCase();
        const shouldSeedTitleFromOriginal =
          Boolean(derivedTitleFromOriginalFileName) &&
          existingTitleFromPhoto.length === 0 &&
          existingTitleFromExif.length === 0;
        const shouldRefreshVideoTitle =
          inferredMediaType === 'video' &&
          Boolean(derivedTitleFromOriginalFileName) &&
          (
            existingTitleFromPhoto.length === 0 ||
            (derivedTitleNormalized &&
              existingTitleNormalized === derivedTitleNormalized)
          );

        const mergedFormData: Partial<PhotoFormData> = {
          ...formDataFromPhoto,
          ...formDataFromExif,
          ...!BLUR_ENABLED && { blurData: undefined },
        };

        if (
          (shouldRefreshVideoTitle || shouldSeedTitleFromOriginal) &&
          derivedTitleFromOriginalFileName
        ) {
          mergedFormData.title = derivedTitleFromOriginalFileName;
        } else if (!photo.title && !mergedFormData.title && atTitle) {
          mergedFormData.title = atTitle;
        }

        if (mergedFormData.title) {
          const normalizedMergedTitle = normalizeTitle(mergedFormData.title);
          mergedFormData.title = normalizedMergedTitle ?? mergedFormData.title;
        }

        if (!photo.caption && !mergedFormData.caption && aiCaption) {
          mergedFormData.caption = aiCaption;
        }

        if (photo.tags.length === 0 && !mergedFormData.tags && aiTags) {
          mergedFormData.tags = aiTags;
        }

        if (
          !photo.semanticDescription &&
          !mergedFormData.semanticDescription &&
          aiSemanticDescription
        ) {
          mergedFormData.semanticDescription = aiSemanticDescription;
        }

        const photoFormDbInsert =
          await convertFormDataToPhotoDbInsertAndLookupRecipeTitle(
            mergedFormData,
          );
        if (convertedMediaResult) {
          applyConvertedMediaToPhoto(photoFormDbInsert, convertedMediaResult);
        }

        await updatePhoto(photoFormDbInsert)
          .then(async () => {
            if (urlToDelete) { await deleteFile(urlToDelete); }
          });

        revalidateAllKeysAndPaths();
      }
    }
  });

export const syncPhotosAction = async (photosToSync: {
  photoId: string,
  onlySyncColorData?: boolean,
}[]) =>
  runAuthenticatedAdminServerAction(async () => {
    for (const { photoId, onlySyncColorData } of photosToSync) {
      await (onlySyncColorData
        ? storeColorDataForPhotoAction(photoId)
        : syncPhotoAction(photoId, { isBatch: true }));
    }
    revalidateAllKeysAndPaths();
  });

export const clearCacheAction = async () =>
  runAuthenticatedAdminServerAction(revalidateAllKeysAndPaths);

// Add or replace subtitle sidecars for a photo
export const addSubtitlesAction = async (formData: FormData) =>
  runAuthenticatedAdminServerAction(async () => {
    const photoId = formData.get('photoId')?.toString() || '';
    const lang = (formData.get('subtitleLang')?.toString() || 'default').trim() || 'default';
    const files = (formData.getAll('subtitleFiles') as unknown as File[]);
    if (!photoId || files.length === 0) { return; }
    const photo = await getPhoto(photoId, true);
    if (!photo) { return; }
    const { fileNameBase } = getFileNamePartsFromStorageUrl(photo.url);
    const payload = await Promise.all(files.map(async f => ({ name: f.name, bytes: await f.arrayBuffer() })));
    await storeUploadedSubtitles({ fileNameBase, files: payload, lang });
    after(revalidateAllKeysAndPaths);
    return;
  });

export const deleteSubtitleAction = async (formData: FormData) =>
  runAuthenticatedAdminServerAction(async () => {
    const photoId = formData.get('photoId')?.toString() || '';
    const fileName = formData.get('subtitleFileName')?.toString() || '';
    if (!photoId || !fileName) { return; }
    const photo = await getPhoto(photoId, true);
    if (!photo) { return; }
    // Delete the subtitle file across all storages and rebuild manifest
    const { fileNameBase } = getFileNamePartsFromStorageUrl(photo.url);
    const all = await getStorageUrlsForPrefix(fileNameBase).catch(() => []);
    const targets = all.filter(({ fileName: fn }) => fn.toLowerCase() === fileName.toLowerCase());
    await Promise.all(targets.map(({ url }) => deleteFile(url).catch(() => undefined)));
    // Rebuild manifest from remaining files
    const remaining = await getStorageUrlsForPrefix(fileNameBase).catch(() => []);
    const manifest = JSON.stringify({ tracks: remaining
      .filter(({ fileName: fn }) => /-subtitles(\.[a-zA-Z0-9_-]+)?\.vtt$/i.test(fn))
      .map(({ fileName: fn, url }) => {
        const match = fn.match(/-subtitles\.([a-zA-Z0-9_-]+)\.vtt$/i);
        const lang = match?.[1] || 'default';
        return { src: url, lang, label: lang.toUpperCase() };
      }) }, null, 0);
    await putFile(Buffer.from(manifest), `${fileNameBase}-subtitles.json`).catch(() => undefined);
    after(revalidateAllKeysAndPaths);
    return;
  });

// Rename a subtitle sidecar by changing its language code
export const renameSubtitleAction = async (formData: FormData) =>
  runAuthenticatedAdminServerAction(async () => {
    const photoId = formData.get('photoId')?.toString() || '';
    const fileName = formData.get('subtitleFileName')?.toString() || '';
    const newLangRaw = formData.get('subtitleNewLang')?.toString() || '';
    if (!photoId || !fileName || !newLangRaw) { return; }
    const newLang = newLangRaw.trim();
    // Allow alphanumerics, dash and underscore
    if (!/^[a-zA-Z0-9_-]{1,16}$/.test(newLang)) { return; }
    const photo = await getPhoto(photoId, true);
    if (!photo) { return; }
    const { fileNameBase } = getFileNamePartsFromStorageUrl(photo.url);
    const newFileName = `${fileNameBase}-subtitles.${newLang}.vtt`;
    if (fileName === newFileName) { return; }

    const all = await getStorageUrlsForPrefix(fileNameBase).catch(() => []);
    const targets = all.filter(({ fileName: fn }) => fn.toLowerCase() === fileName.toLowerCase());
    await Promise.all(targets.map(async ({ url }) => {
      try {
        const copied = await copyFile(url, newFileName);
        if (copied) { await deleteFile(url).catch(() => undefined); }
      } catch {
        // best-effort per storage
      }
    }));

    // Rebuild manifest
    const remaining = await getStorageUrlsForPrefix(fileNameBase).catch(() => []);
    const manifest = JSON.stringify({ tracks: remaining
      .filter(({ fileName: fn }) => /-subtitles(\.[a-zA-Z0-9_-]+)?\.vtt$/i.test(fn))
      .map(({ fileName: fn, url }) => {
        const match = fn.match(/-subtitles\.([a-zA-Z0-9_-]+)\.vtt$/i);
        const lang = match?.[1] || 'default';
        return { src: url, lang, label: lang.toUpperCase() };
      }) }, null, 0);
    await putFile(Buffer.from(manifest), `${fileNameBase}-subtitles.json`).catch(() => undefined);
    after(revalidateAllKeysAndPaths);
    return;
  });

// Subtitle language list: fetch, add, delete
export const getSubtitleLanguagesAction = async () =>
  runAuthenticatedAdminServerAction(async () => getSubtitleLanguages());

export const addSubtitleLanguageAction = async (code: string, label?: string) =>
  runAuthenticatedAdminServerAction(async () => {
    const normalized = (code || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,16}$/.test(normalized)) { return; }
    await addSubtitleLanguage(normalized, label);
    return true;
  });

export const deleteSubtitleLanguageAction = async (code: string) =>
  runAuthenticatedAdminServerAction(async () => {
    const normalized = (code || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,16}$/.test(normalized)) { return; }
    await deleteSubtitleLanguage(normalized);
    return true;
  });

// Delete any single storage asset under the photo's base (safety: not the main file)
export const deleteStorageAssetAction = async (formData: FormData) =>
  runAuthenticatedAdminServerAction(async () => {
    const photoId = formData.get('photoId')?.toString() || '';
    const assetFileName = formData.get('assetFileName')?.toString() || '';
    if (!photoId || !assetFileName) { return; }
    const photo = await getPhoto(photoId, true);
    if (!photo) { return; }
    const { fileName: mainFileName, fileNameBase } = getFileNamePartsFromStorageUrl(photo.url);
    if (assetFileName === mainFileName) {
      throw new Error('Refusing to delete primary media file.');
    }
    // Delete this asset across all configured storages
    const all = await getStorageUrlsForPrefix(fileNameBase).catch(() => []);
    const targets = all.filter(({ fileName }) => fileName.toLowerCase() === assetFileName.toLowerCase());
    await Promise.all(targets.map(({ url }) => deleteFile(url).catch(() => undefined)));
    // If deleting a subtitle, rebuild manifest
    if (/-subtitles(\.[a-zA-Z0-9_-]+)?\.vtt$/i.test(assetFileName)) {
      const remaining = await getStorageUrlsForPrefix(fileNameBase).catch(() => []);
      const manifest = JSON.stringify({ tracks: remaining
        .filter(({ fileName: fn }) => /-subtitles(\.[a-zA-Z0-9_-]+)?\.vtt$/i.test(fn))
        .map(({ fileName: fn, url }) => {
          const match = fn.match(/-subtitles\.([a-zA-Z0-9_-]+)\.vtt$/i);
          const lang = match?.[1] || 'default';
          return { src: url, lang, label: lang.toUpperCase() };
        }) }, null, 0);
      await putFile(Buffer.from(manifest), `${fileNameBase}-subtitles.json`).catch(() => undefined);
    }
    after(revalidateAllKeysAndPaths);
    return;
  });

export const streamAiImageQueryAction = async (
  imageBase64: string,
  query: AiImageQuery,
  existingTitle?: string,
) =>
  runAuthenticatedAdminServerAction(async () => {
    const existingTags = await getUniqueTags();
    return streamOpenAiImageQuery(
      imageBase64,
      getAiImageQuery(query, existingTitle, existingTags),
    );
  });

export const getImageBlurAction = async (url: string) =>
  runAuthenticatedAdminServerAction(() => blurImageFromUrl(url));

// Public/Private actions

export const getPhotosAction = async (
  options: PhotoQueryOptions,
  warmOnly?: boolean,
) => {
  if (warmOnly) {
    return [];
  } else {
    return areOptionsSensitive(options)
      ? runAuthenticatedAdminServerAction(() => getPhotos(options))
      : getPhotos(options);
  }
};

export const getPhotosCachedAction = async (
  options: PhotoQueryOptions,
  warmOnly?: boolean,
) => {
  if (warmOnly) {
    return [];
  } else {
    return areOptionsSensitive(options)
      ? runAuthenticatedAdminServerAction(() => getPhotosCached(options))
      : getPhotosCached(options);
  }
};

// Public actions

export const searchPhotosAction = async (query: string) =>
  getPhotos({ query, limit: 10 })
    .catch(e => {
      console.error('Could not query photos', e);
      return [] as Photo[];
    });



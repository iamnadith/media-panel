'use server';

import { runAuthenticatedAdminServerAction } from '@/auth/server';
import { testRedisConnection } from '@/platforms/redis';
import { testOpenAiConnection } from '@/platforms/openai';
import { testDatabaseConnection } from '@/platforms/postgres';
import { testStorageConnection } from '@/platforms/storage';
import { testGooglePlacesConnection } from '@/platforms/google-places';
import { APP_CONFIGURATION } from '@/app/config';
import { getUnregisteredStorageUploads } from './processing/server';
import {
  getMediaMeta,
  getUniqueCategories,
  getMediaTypeCounts,
  getUniqueTags,
  getUniqueRecipes,
  getMediaInNeedOfUpdateCount,
  countMediaProcessing,
} from '@/media/query';
import {
  getGitHubMetaForCurrentApp,
  indicatorStatusForSignificantInsights,
} from './insights';
import { getAlbumsWithMeta } from '@/album/query';

export type AdminData = Awaited<ReturnType<typeof getAdminDataAction>>;

export const getAdminDataAction = async () =>
  runAuthenticatedAdminServerAction(async () => {
    const [
      photosCount,
      photosCountHidden,
      photosCountNeedSync,
      codeMeta,
      uploadsCount,
      processingCount,
      albumsCount,
      categoriesCount,
      tagsCount,
      recipesCount,
      mediaTypeCounts,
    ] = await Promise.all([
      getMediaMeta()
        .then(({ count }) => count)
        .catch(() => 0),
      getMediaMeta({ hidden: 'only' })
        .then(({ count }) => count)
        .catch(() => 0),
      getMediaInNeedOfUpdateCount(),
      getGitHubMetaForCurrentApp(),
      getUnregisteredStorageUploads()
        .then(urls => urls.length)
        .catch(e => {
          console.error(`Error getting blob upload urls: ${e}`);
          return 0;
        }),
      Promise.all([
        countMediaProcessing().catch(() => 0),
        getUnregisteredStorageUploads()
          .then(urls => urls.length)
          .catch(() => 0),
      ]).then(([mediaProcessingCount, detectedUploadCount]) =>
        mediaProcessingCount + detectedUploadCount),
      getAlbumsWithMeta()
        .then(albums => albums.length)
        .catch(() => 0),
      getUniqueCategories()
        .then(categories => categories.length)
        .catch(() => 0),
      getUniqueTags()
        .then(tags => tags.length)
        .catch(() => 0),
      getUniqueRecipes()
        .then(recipes => recipes.length)
        .catch(() => 0),
      getMediaTypeCounts({ hidden: 'include' })
        .catch(() => ({ photos: 0, videos: 0, total: 0 })),
    ]);

    const insightsIndicatorStatus = indicatorStatusForSignificantInsights({
      codeMeta,
      photosCountNeedSync,
    });

    const photosCountTotal = (
      photosCount !== undefined &&
      photosCountHidden !== undefined
    )
      ? photosCount + photosCountHidden
      : undefined;

    return {
      photosCount,
      photosCountHidden,
      photosCountNeedSync,
      photosCountTotal,
      mediaCounts: {
        photos: mediaTypeCounts.photos,
        videos: mediaTypeCounts.videos,
        total: mediaTypeCounts.total,
      },
      uploadsCount,
      processingCount,
      albumsCount,
      categoriesCount,
      tagsCount,
      recipesCount,
      insightsIndicatorStatus,
    } as const;
  });

const scanForError = (
  shouldCheck: boolean,
  promise: () => Promise<any>,
): Promise<string> =>
  shouldCheck
    ? promise()
      .then(() => '')
      .catch(error => error.message)
    : Promise.resolve('');

export const testConnectionsAction = async () =>
  runAuthenticatedAdminServerAction(async () => {
    const {
      hasDatabase,
      hasStorageProvider,
      hasRedisStorage,
      hasLocationServices,
      isAiTextGenerationEnabled,
    } = APP_CONFIGURATION;

    const [
      databaseError,
      storageError,
      redisError,
      aiError,
      locationError,
    ] = await Promise.all([
      scanForError(hasDatabase, testDatabaseConnection),
      scanForError(hasStorageProvider, testStorageConnection),
      scanForError(hasRedisStorage, testRedisConnection),
      scanForError(isAiTextGenerationEnabled, testOpenAiConnection),
      scanForError(hasLocationServices, testGooglePlacesConnection),
    ]);

    return {
      databaseError,
      storageError,
      redisError,
      aiError,
      locationError,
    };
  });

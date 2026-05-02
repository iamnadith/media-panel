import {
  addFailedUploadAction,
  addUploadsAction,
} from '@/media/actions';
import {
  generateLocalNaivePostgresString,
  generateLocalPostgresString,
} from '@/utility/date';
import { readStreamableValue } from '@ai-sdk/rsc';
import {
  clearAutoAddProcessingUrl,
  markAutoAddProcessingUrl,
} from './auto-add';
import type { UploadMetadata } from '.';

export type UploadProcessingUpdate = {
  url?: string
  status?: 'uploading' | 'waiting' | 'adding' | 'added' | 'error'
  statusMessage?: string
  progress?: number
};

export type UploadProcessingResult = {
  status: 'added' | 'error'
  statusMessage: string
};

export const processUploadToMedia = async ({
  url,
  title,
  originalFileName,
  metadata,
  isCancelled,
  onUpdate,
}: {
  url: string
  title: string
  originalFileName?: string
  metadata?: UploadMetadata
  isCancelled?: () => boolean
  onUpdate?: (update: UploadProcessingUpdate) => void
}): Promise<UploadProcessingResult> => {
  let processingFailed = false;
  let processingError = '';
  const addFailedMedia = async (errorMessage: string) => {
    const result = await addFailedUploadAction({
      url,
      title,
      originalFileName,
      preferredFileNameBase: metadata?.preferredFileNameBase,
      overwriteMediaId: metadata?.overwriteMediaId,
      overwriteTargetUrls: metadata?.overwriteTargetUrls,
      errorMessage,
    });
    onUpdate?.({
      url,
      status: 'adding',
      statusMessage: 'Adding to database',
      progress: 1,
    });

    return {
      status: result.status,
      statusMessage: result.statusMessage,
    } satisfies UploadProcessingResult;
  };

  markAutoAddProcessingUrl(url);
  onUpdate?.({
    url,
    status: 'adding',
    statusMessage: 'Generating metadata',
    progress: 0,
  });

  try {
    const stream = await addUploadsAction({
      uploadUrls: [url],
      uploadTitles: [title],
      uploadOriginalFileNames: [originalFileName],
      uploadOverwriteMediaIds: [metadata?.overwriteMediaId],
      uploadOverwriteTargetUrls: [metadata?.overwriteTargetUrls],
      uploadPreferredFileNameBases: [metadata?.preferredFileNameBase],
      takenAtLocal: generateLocalPostgresString(),
      takenAtNaiveLocal: generateLocalNaivePostgresString(),
      shouldRevalidateAllKeysAndPaths: true,
    });

    for await (const data of readStreamableValue(stream)) {
      if (isCancelled?.()) {
        return {
          status: 'error',
          statusMessage: 'Processing cancelled',
        };
      }
      if (data?.url !== url) { continue; }

      if (data.status === 'error') {
        processingFailed = true;
        processingError = data.statusMessage ?? 'Processing failed';
        onUpdate?.({
          url,
          status: 'adding',
          statusMessage: 'Transferring to media storage',
          progress: data.progress,
        });
        continue;
      }
      onUpdate?.(data);
    }

    if (processingFailed) {
      onUpdate?.({
        url,
        status: 'adding',
        statusMessage: 'Transferring to media storage',
        progress: 1,
      });
      return await addFailedMedia(processingError || 'Processing failed');
    }

    return {
      status: 'added',
      statusMessage: 'Added',
    };
  } catch (error: any) {
    const message = error?.message || 'Processing failed';
    try {
      onUpdate?.({
        url,
        status: 'adding',
        statusMessage: 'Transferring to media storage',
        progress: 1,
      });
      return await addFailedMedia(message);
    } catch (fallbackError: any) {
      const fallbackMessage =
        fallbackError?.message ||
        message ||
        'Processing failed';
      onUpdate?.({
        url,
        status: 'error',
        statusMessage: fallbackMessage,
        progress: 1,
      });
      return {
        status: 'error',
        statusMessage: fallbackMessage,
      };
    }
  } finally {
    clearAutoAddProcessingUrl(url);
  }
};

import { addUploadsAction } from '@/media/actions';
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
      }
      onUpdate?.(data);
    }

    if (processingFailed) {
      return {
        status: 'error',
        statusMessage: processingError || 'Processing failed',
      };
    }

    return {
      status: 'added',
      statusMessage: 'Added',
    };
  } catch (error: any) {
    return {
      status: 'error',
      statusMessage: error?.message || 'Processing failed',
    };
  } finally {
    clearAutoAddProcessingUrl(url);
  }
};

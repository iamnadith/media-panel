import {
  clearAutoAddProcessingUrl,
  markAutoAddProcessingUrl,
} from './auto-add';
import type { UploadMetadata } from '.';
import { PROCESSING_ORCHESTRATOR_ENABLED } from '@/app/config';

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

const registerUploadLocally = async ({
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
  const {
    addUploadsAction,
  } = await import('@/media/actions');
  const {
    generateLocalNaivePostgresString,
    generateLocalPostgresString,
  } = await import('@/utility/date');
  const { readStreamableValue } = await import('@ai-sdk/rsc');
  let processingFailed = false;
  let processingError = '';

  markAutoAddProcessingUrl(url);
  onUpdate?.({
    url,
    status: 'adding',
    statusMessage: 'Registering media',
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
        processingError = data.statusMessage ?? 'Registration failed';
        onUpdate?.({
          url,
          status: 'error',
          statusMessage: processingError,
          progress: data.progress,
        });
        continue;
      }
      onUpdate?.(data);
    }

    if (processingFailed) {
      return {
        status: 'error',
        statusMessage: processingError || 'Registration failed',
      };
    }

    return {
      status: 'added',
      statusMessage: 'Queued for processing',
    };
  } catch (error: any) {
    const message = error?.message || 'Registration failed';
    onUpdate?.({
      url,
      status: 'error',
      statusMessage: message,
      progress: 1,
    });
    return {
      status: 'error',
      statusMessage: message,
    };
  } finally {
    clearAutoAddProcessingUrl(url);
  }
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
  if (PROCESSING_ORCHESTRATOR_ENABLED) {
    markAutoAddProcessingUrl(url);
    onUpdate?.({
      url,
      status: 'adding',
      statusMessage: 'Queued for background registration',
      progress: 0,
    });

    try {
      const response = await fetch('/api/processing/trigger', {
        method: 'POST',
      });
      const data = await response.json().catch(() => ({})) as {
        error?: string
        triggered?: boolean
      };
      if (!response.ok) {
        throw new Error(data.error || 'Unable to trigger background processing');
      }
      if (!data.triggered) {
        throw new Error('Background processor is unavailable');
      }
      onUpdate?.({
        url,
        status: 'added',
        statusMessage: 'Queued for background processing',
        progress: 1,
      });
      return {
        status: 'added',
        statusMessage: 'Queued for background processing',
      };
    } catch (error: any) {
      const message =
        error?.message || 'Unable to trigger background processing';
      onUpdate?.({
        url,
        status: 'waiting',
        statusMessage: `${message}. Falling back to direct registration`,
        progress: 0,
      });
      return registerUploadLocally({
        url,
        title,
        originalFileName,
        metadata,
        isCancelled,
        onUpdate,
      });
    } finally {
      clearAutoAddProcessingUrl(url);
    }
  }

  return registerUploadLocally({
    url,
    title,
    originalFileName,
    metadata,
    isCancelled,
    onUpdate,
  });
};

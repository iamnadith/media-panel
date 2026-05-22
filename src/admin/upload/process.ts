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

const MAX_TRIGGER_RETRIES = 3;

const triggerBackgroundProcessing = async () => {
  const response = await fetch('/api/processing/trigger', {
    method: 'POST',
    cache: 'no-store',
  });
  const data = await response.json().catch(() => ({} as {
    error?: string
    triggered?: boolean
  }));
  if (!response.ok || !data.triggered) {
    throw new Error(
      data.error ||
      (!data.triggered
        ? 'Background processor is unavailable'
        : 'Unable to trigger background processing'),
    );
  }
};

export const processUploadToMedia = async ({
  url,
  title: _title,
  originalFileName: _originalFileName,
  metadata: _metadata,
  isCancelled: _isCancelled,
  onUpdate,
}: {
  url: string
  title: string
  originalFileName?: string
  metadata?: UploadMetadata
  isCancelled?: () => boolean
  onUpdate?: (update: UploadProcessingUpdate) => void
}): Promise<UploadProcessingResult> => {
  markAutoAddProcessingUrl(url);
  onUpdate?.({
    url,
    status: 'adding',
    statusMessage: 'Queued for worker registration',
    progress: 0,
  });

  try {
    for (let attempt = 0; attempt < MAX_TRIGGER_RETRIES; attempt += 1) {
      try {
        await triggerBackgroundProcessing();
        onUpdate?.({
          url,
          status: 'added',
          statusMessage: 'Queued for worker registration',
          progress: 1,
        });
        return {
          status: 'added',
          statusMessage: 'Queued for worker registration',
        };
      } catch (error) {
        if (attempt >= MAX_TRIGGER_RETRIES - 1) {
          throw error;
        }
        await new Promise(resolve => {
          window.setTimeout(resolve, 1200 * (attempt + 1));
        });
      }
    }

    onUpdate?.({
      url,
      status: 'added',
      statusMessage: 'Queued for worker registration',
      progress: 1,
    });
    return {
      status: 'added',
      statusMessage: 'Queued for worker registration',
    };
  } catch (error: any) {
    const message =
      error?.message || 'Unable to trigger background processing';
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

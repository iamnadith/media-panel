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
    // Trigger processing asynchronously so uploads do not remain "stuck"
    // at 100% while waiting for orchestrator response.
    void fetch('/api/processing/trigger', {
      method: 'POST',
    })
      .then(async response => {
        const data = await response.json().catch(() => ({})) as {
          error?: string
          triggered?: boolean
        };
        if (!response.ok || !data.triggered) {
          throw new Error(
            data.error ||
            (!data.triggered
              ? 'Background processor is unavailable'
              : 'Unable to trigger background processing'),
          );
        }
      })
      .catch(error => {
        console.error('Background processing trigger failed', error);
      });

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

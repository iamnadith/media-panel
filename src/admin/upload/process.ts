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
  markAutoAddProcessingUrl(url);
  onUpdate?.({
    url,
    status: 'adding',
    statusMessage: 'Notifying registration worker',
    progress: 1,
  });

  try {
    if (isCancelled?.()) {
      return {
        status: 'error',
        statusMessage: 'Registration canceled',
      };
    }

    const response = await fetch('/api/processing/upload-hint', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        url,
        originalFileName: metadata?.originalFileName ?? originalFileName,
        title: metadata?.title ?? title,
      }),
    });

    const data = await response.json().catch(() => ({})) as {
      error?: string
      statusMessage?: string
    };

    if (!response.ok) {
      return {
        status: 'error',
        statusMessage:
          data.error ||
          data.statusMessage ||
          'Failed to queue upload for worker scan',
      };
    }

    const statusMessage = data.statusMessage || 'Queued for worker scan';

    onUpdate?.({
      url,
      status: 'added',
      statusMessage,
      progress: 1,
    });
    return {
      status: 'added',
      statusMessage,
    };
  } finally {
    clearAutoAddProcessingUrl(url);
  }
};

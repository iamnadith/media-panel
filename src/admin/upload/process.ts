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
    statusMessage: 'Upload complete',
    progress: 1,
  });

  try {
    if (isCancelled?.()) {
      return {
        status: 'error',
        statusMessage: 'Registration canceled',
      };
    }

    onUpdate?.({
      url,
      status: 'added',
      statusMessage: 'Queued for worker scan',
      progress: 1,
    });
    return {
      status: 'added',
      statusMessage: 'Queued for worker scan',
    };
  } finally {
    clearAutoAddProcessingUrl(url);
  }
};

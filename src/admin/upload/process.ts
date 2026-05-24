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

const MAX_REGISTER_RETRIES = 3;
const RETRYABLE_REGISTER_STATUS_CODES = new Set([408, 425, 429, 500, 502, 503, 504]);
const RETRYABLE_REGISTER_ERROR_PATTERNS = [
  /timed out/i,
  /timeout/i,
  /network/i,
  /temporar/i,
  /unavailable/i,
  /rate limit/i,
];

const wait = (ms: number) =>
  new Promise(resolve => {
    window.setTimeout(resolve, ms);
  });

const isRetryableRegisterError = (error: unknown) => {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return false;
  }
  const message = error instanceof Error
    ? error.message
    : String(error ?? '');
  return RETRYABLE_REGISTER_ERROR_PATTERNS.some(pattern => pattern.test(message));
};

const registerUploadDirectly = async ({
  url,
  title,
  originalFileName,
  metadata,
}: {
  url: string
  title: string
  originalFileName?: string
  metadata?: UploadMetadata
}) => {
  const response = await fetch('/api/processing/register', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      url,
      title,
      originalFileName,
      overwriteMediaId: metadata?.overwriteMediaId,
      overwriteTargetUrls: metadata?.overwriteTargetUrls,
      preferredFileNameBase: metadata?.preferredFileNameBase,
    }),
    cache: 'no-store',
  });

  const data = await response.json().catch(() => ({} as {
    ok?: boolean
    error?: string
    statusMessage?: string
  }));

  if (!response.ok || data.ok === false) {
    const error = new Error(
      data.error ||
      data.statusMessage ||
      'Unable to register media',
    ) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }

  return {
    statusMessage:
      typeof data.statusMessage === 'string' && data.statusMessage.trim()
        ? data.statusMessage.trim()
        : 'Queued',
  };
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
    statusMessage: 'Registering media',
    progress: 1,
  });

  try {
    for (let attempt = 0; attempt < MAX_REGISTER_RETRIES; attempt += 1) {
      if (isCancelled?.()) {
        return {
          status: 'error',
          statusMessage: 'Registration canceled',
        };
      }

      try {
        const result = await registerUploadDirectly({
          url,
          title,
          originalFileName,
          metadata,
        });
        onUpdate?.({
          url,
          status: 'added',
          statusMessage: result.statusMessage,
          progress: 1,
        });
        return {
          status: 'added',
          statusMessage: result.statusMessage,
        };
      } catch (error) {
        const status = (error as { status?: number })?.status;
        const canRetry =
          attempt < MAX_REGISTER_RETRIES - 1 &&
          (
            (typeof status === 'number' && RETRYABLE_REGISTER_STATUS_CODES.has(status)) ||
            isRetryableRegisterError(error)
          );

        if (!canRetry) {
          throw error;
        }

        onUpdate?.({
          url,
          status: 'adding',
          statusMessage: `Retrying registration (${attempt + 1}/${MAX_REGISTER_RETRIES - 1})`,
          progress: 1,
        });
        await wait((attempt + 1) * 1200);
      }
    }

    return {
      status: 'error',
      statusMessage: 'Unable to register media',
    };
  } catch (error: any) {
    const message =
      error?.message || 'Unable to register media';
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

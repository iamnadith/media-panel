import { formatBytes } from '@/utility/number';
import type { OnUploadProgressCallback } from '@vercel/blob';
import { PATH_API_PRESIGNED_URL, PATH_API_STORAGE_MULTIPART } from '@/app/path';

const DRIVE_LIST_TIMEOUT_MS = 2500;
const DRIVE_UPLOAD_REQUEST_TIMEOUT_MS = 30000;
const DRIVE_MUTATION_TIMEOUT_MS = 30000;
const DRIVE_UPLOAD_STALL_TIMEOUT_MS = 90000;
const DRIVE_MULTIPART_THRESHOLD_BYTES = 64 * 1024 * 1024;
const DRIVE_MULTIPART_PART_SIZE_BYTES = 32 * 1024 * 1024;

const DRIVE_BASE_URL = (process.env.DRIVE_STORAGE_BASE_URL || '').replace(/\/+$/, '');
const DRIVE_PROJECT_ID = process.env.NEXT_PUBLIC_DRIVE_STORAGE_PROJECT_ID || '';
const DRIVE_BUCKET = process.env.NEXT_PUBLIC_DRIVE_STORAGE_BUCKET || '';
const DRIVE_API_KEY = process.env.DRIVE_STORAGE_API_KEY || '';
const DRIVE_OBJECT_BASE_URL = DRIVE_BASE_URL && DRIVE_BUCKET
  ? `${DRIVE_BASE_URL}/${encodeURIComponent(DRIVE_BUCKET)}`
  : '';
const DRIVE_API_BASE_URL = (() => {
  if (!DRIVE_BASE_URL) { return ''; }
  try {
    return new URL(DRIVE_BASE_URL).origin;
  } catch {
    return '';
  }
})();

export const DRIVE_STORAGE_BASE_URL = DRIVE_BASE_URL || undefined;
export const DRIVE_STORAGE_OBJECT_BASE_URL = DRIVE_OBJECT_BASE_URL || undefined;

export const isDriveStorageConfigured = () =>
  Boolean(DRIVE_BASE_URL && DRIVE_API_BASE_URL && DRIVE_OBJECT_BASE_URL && DRIVE_PROJECT_ID && DRIVE_BUCKET && DRIVE_API_KEY);

const fetchWithTimeout = async (
  input: string,
  init: RequestInit,
  timeoutMs: number,
) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort(new DOMException('Drive request timed out.', 'TimeoutError'));
  }, timeoutMs);
  const parentSignal = init.signal;
  const abortFromParent = () => controller.abort(parentSignal?.reason);

  parentSignal?.addEventListener('abort', abortFromParent, { once: true });
  if (parentSignal?.aborted) {
    abortFromParent();
  }

  try {
    return await fetch(input, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
    parentSignal?.removeEventListener('abort', abortFromParent);
  }
};

const readDriveError = async (response: Response, fallback: string) => {
  const data = await response.json().catch(() => ({} as { error?: string }));
  return data.error || fallback;
};

const headers = () => ({
  Authorization: `Bearer ${DRIVE_API_KEY}`,
  'X-Drive-Project': DRIVE_PROJECT_ID,
  'X-Drive-Bucket': DRIVE_BUCKET,
});

const objectUrlForKey = (key: string) => `${DRIVE_OBJECT_BASE_URL}/${key.split('/').map(encodeURIComponent).join('/')}`;

type DriveMultipartPart = {
  partNumber: number;
  etag: string;
};

type DriveMultipartBridgeResponse = {
  uploadId?: string;
  url?: string;
  error?: string;
};

export const isUrlFromDrive = (url?: string) =>
  Boolean(DRIVE_STORAGE_OBJECT_BASE_URL && url?.startsWith(DRIVE_STORAGE_OBJECT_BASE_URL));

export const driveKeyFromUrl = (url: string) => {
  const [urlWithoutQuery] = url.split('?');
  if (!DRIVE_OBJECT_BASE_URL || !urlWithoutQuery.startsWith(DRIVE_OBJECT_BASE_URL)) {
    throw new Error(`URL is not from configured Drive storage: ${url}`);
  }
  const relative = urlWithoutQuery.slice(DRIVE_OBJECT_BASE_URL.length).replace(/^\/+/, '');
  return relative.split('/').map(decodeURIComponent).join('/');
};

export const driveCreatePresignedUpload = async (key: string, contentType?: string) => {
  const search = new URLSearchParams({
    projectId: DRIVE_PROJECT_ID,
    bucket: DRIVE_BUCKET,
    ...(contentType ? { contentType } : {}),
  });
  const response = await fetchWithTimeout(`${DRIVE_API_BASE_URL}/api/v1/storage/presigned-url/${encodeURIComponent(key)}?${search.toString()}`, {
    headers: headers(),
    cache: 'no-store',
  }, DRIVE_UPLOAD_REQUEST_TIMEOUT_MS);
  if (!response.ok) {
    throw new Error(await readDriveError(response, 'Unable to create Drive upload URL.'));
  }
  return response.json() as Promise<{ url: string }>;
};

export const driveFinalizeUpload = async (key: string) => {
  const response = await fetchWithTimeout(`${DRIVE_API_BASE_URL}/api/v1/storage/finalize`, {
    method: 'POST',
    headers: {
      ...headers(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ projectId: DRIVE_PROJECT_ID, bucket: DRIVE_BUCKET, key }),
    cache: 'no-store',
  }, DRIVE_MUTATION_TIMEOUT_MS);
  if (!response.ok) {
    throw new Error(await readDriveError(response, 'Unable to finalize Drive upload.'));
  }
  return response.json();
};

const driveObjectExists = async (key: string) => {
  const search = new URLSearchParams({
    projectId: DRIVE_PROJECT_ID,
    bucket: DRIVE_BUCKET,
    prefix: key,
    limit: '5',
  });
  const response = await fetchWithTimeout(
    `${DRIVE_API_BASE_URL}/api/v1/storage/list?${search.toString()}`,
    {
      headers: headers(),
      cache: 'no-store',
    },
    DRIVE_UPLOAD_REQUEST_TIMEOUT_MS,
  );
  if (!response.ok) {
    return false;
  }
  const data = await response.json().catch(() => ({} as {
    objects?: Array<{ key?: string; fileName?: string }>
  }));
  return (data.objects || []).some((item: { key?: string; fileName?: string }) =>
    item.key === key || item.fileName === key);
};

const driveMultipartRequest = async (body: Record<string, unknown>) => {
  const response = await fetch(PATH_API_STORAGE_MULTIPART, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  const data = await response.json().catch(() => ({} as DriveMultipartBridgeResponse));
  if (!response.ok) {
    throw new Error(data.error || 'Drive multipart request failed.');
  }
  return data;
};

const uploadDriveMultipartPart = async (
  url: string,
  blob: Blob,
  uploadedBytesBeforePart: number,
  totalBytes: number,
  onUploadProgress?: OnUploadProgressCallback,
  abortSignal?: AbortSignal,
) => {
  return new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let settled = false;
    let stallTimer: number | undefined;

    const clearStallTimer = () => {
      if (stallTimer) {
        window.clearTimeout(stallTimer);
        stallTimer = undefined;
      }
    };
    const rejectOnce = (error: Error | DOMException) => {
      if (settled) { return; }
      settled = true;
      clearStallTimer();
      reject(error);
    };
    const resolveOnce = (etag: string) => {
      if (settled) { return; }
      settled = true;
      clearStallTimer();
      resolve(etag);
    };
    const resetStallTimer = () => {
      clearStallTimer();
      stallTimer = window.setTimeout(() => {
        rejectOnce(new Error('Multipart upload stalled before Drive-backed storage finished. Retry the upload.'));
        xhr.abort();
      }, DRIVE_UPLOAD_STALL_TIMEOUT_MS);
    };

    xhr.open('PUT', url);
    xhr.timeout = 0;
    resetStallTimer();
    xhr.upload.onprogress = event => {
      resetStallTimer();
      if (!event.lengthComputable || totalBytes <= 0) {
        return;
      }
      const loaded = uploadedBytesBeforePart + event.loaded;
      onUploadProgress?.({
        loaded,
        total: totalBytes,
        percentage: totalBytes > 0 ? loaded / totalBytes : 0,
      });
    };
    xhr.onload = () => {
      const etag = xhr.getResponseHeader('etag') || xhr.getResponseHeader('ETag') || '';
      if (xhr.status < 200 || xhr.status >= 300) {
        rejectOnce(new Error(xhr.responseText || `Multipart upload part failed with status ${xhr.status}.`));
        return;
      }
      if (!etag) {
        rejectOnce(new Error(
          'Multipart upload part completed without an ETag response header. ' +
          'Expose ETag in the bucket CORS config with Access-Control-Expose-Headers.',
        ));
        return;
      }
      resolveOnce(etag.replace(/^W\//, '').trim());
    };
    xhr.onerror = () => rejectOnce(new Error(
      'Multipart upload failed before Drive-backed storage returned a response. ' +
      'Check bucket CORS, network stability, and upload URL expiry.',
    ));
    xhr.ontimeout = () => rejectOnce(new Error(
      'Multipart upload timed out before Drive-backed storage finished. Retry the upload.',
    ));
    xhr.onabort = () => rejectOnce(new DOMException('The upload was canceled.', 'AbortError'));
    abortSignal?.addEventListener('abort', () => xhr.abort(), { once: true });
    if (abortSignal?.aborted) {
      xhr.abort();
      return;
    }
    xhr.send(blob);
  });
};

const driveUploadMultipartFromClient = async (
  file: File | Blob,
  key: string,
  onUploadProgress?: OnUploadProgressCallback,
  abortSignal?: AbortSignal,
) => {
  const totalBytes = typeof file.size === 'number' ? file.size : 0;
  const start = await driveMultipartRequest({
    action: 'start',
    key,
    contentType: file.type || undefined,
  });
  const uploadId = start.uploadId;
  if (!uploadId) {
    throw new Error('Drive multipart upload did not return an uploadId.');
  }

  const parts: DriveMultipartPart[] = [];
  let uploadedBytes = 0;

  try {
    const partCount = Math.max(1, Math.ceil(totalBytes / DRIVE_MULTIPART_PART_SIZE_BYTES));
    for (let index = 0; index < partCount; index += 1) {
      if (abortSignal?.aborted) {
        throw new DOMException('The upload was canceled.', 'AbortError');
      }
      const partNumber = index + 1;
      const partStart = index * DRIVE_MULTIPART_PART_SIZE_BYTES;
      const partEnd = Math.min(totalBytes, partStart + DRIVE_MULTIPART_PART_SIZE_BYTES);
      const partBlob = file.slice(partStart, partEnd);
      const part = await driveMultipartRequest({
        action: 'part',
        key,
        uploadId,
        partNumber,
      });
      if (!part.url) {
        throw new Error(`Drive multipart upload did not return a URL for part ${partNumber}.`);
      }
      const etag = await uploadDriveMultipartPart(
        part.url,
        partBlob,
        uploadedBytes,
        totalBytes,
        onUploadProgress,
        abortSignal,
      );
      uploadedBytes += partBlob.size;
      parts.push({ partNumber, etag });
    }

    await driveMultipartRequest({
      action: 'complete',
      key,
      uploadId,
      parts,
    });
    return objectUrlForKey(key);
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'AbortError')) {
      await driveMultipartRequest({
        action: 'abort',
        key,
        uploadId,
      }).catch(() => undefined);
    }
    throw error;
  }
};

export const driveUploadFromClient = async (
  file: File | Blob,
  key: string,
  onUploadProgress?: OnUploadProgressCallback,
  abortSignal?: AbortSignal,
) => {
  if (typeof file.size === 'number' && file.size >= DRIVE_MULTIPART_THRESHOLD_BYTES) {
    return driveUploadMultipartFromClient(file, key, onUploadProgress, abortSignal);
  }

  const triggerFinalizeUpload = () =>
    fetch(`${PATH_API_PRESIGNED_URL}/${encodeURIComponent(key)}`, {
      method: 'POST',
      signal: abortSignal,
      keepalive: true,
    }).catch(() => undefined);

  const presignResponse = await fetch(`${PATH_API_PRESIGNED_URL}/${encodeURIComponent(key)}`, {
    signal: abortSignal,
  });
  if (!presignResponse.ok) {
    const data = await presignResponse.json().catch(() => ({} as { error?: string }));
    throw new Error(data.error || 'Unable to create Drive upload URL.');
  }
  const presignedUrl = (await presignResponse.text()).trim();
  let uploadResponse: Response | undefined;
  let uploadError: unknown;
  let didSendFullPayload = false;

  try {
    uploadResponse = await new Promise<Response>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      let settled = false;
      let stallTimer: number | undefined;
      const clearStallTimer = () => {
        if (stallTimer) {
          window.clearTimeout(stallTimer);
          stallTimer = undefined;
        }
      };
      const rejectOnce = (error: Error | DOMException) => {
        if (settled) { return; }
        settled = true;
        clearStallTimer();
        reject(error);
      };
      const resolveOnce = (response: Response) => {
        if (settled) { return; }
        settled = true;
        clearStallTimer();
        resolve(response);
      };
      const resetStallTimer = () => {
        clearStallTimer();
        stallTimer = window.setTimeout(() => {
          rejectOnce(new Error(
            'Upload stalled before Drive-backed storage returned a response. Retry the upload.',
          ));
          xhr.abort();
        }, DRIVE_UPLOAD_STALL_TIMEOUT_MS);
      };

      xhr.open('PUT', presignedUrl);
      xhr.timeout = 0;
      xhr.responseType = 'text';
      if (file.type) {
        xhr.setRequestHeader('Content-Type', file.type);
      }
      resetStallTimer();
      xhr.upload.onprogress = event => {
        resetStallTimer();
        if (event.lengthComputable) {
          if (event.total > 0 && event.loaded >= event.total) {
            didSendFullPayload = true;
          }
          onUploadProgress?.({
            loaded: event.loaded,
            total: event.total,
            percentage: event.total > 0 ? event.loaded / event.total : 0,
          });
        }
      };
      xhr.onload = () => {
        resolveOnce(new Response(xhr.responseText, {
          status: xhr.status,
          statusText: xhr.statusText,
        }));
      };
      xhr.onerror = () => rejectOnce(new Error(
        'Upload failed before Drive-backed storage returned a response. ' +
        'Check bucket CORS, network stability, and upload URL expiry.',
      ));
      xhr.ontimeout = () => rejectOnce(new Error(
        'Upload timed out before Drive-backed storage finished. Retry the upload.',
      ));
      xhr.onabort = () => rejectOnce(new DOMException('The upload was canceled.', 'AbortError'));
      abortSignal?.addEventListener('abort', () => xhr.abort(), { once: true });
      if (abortSignal?.aborted) {
        xhr.abort();
        return;
      }
      xhr.send(file);
    });
  } catch (error) {
    uploadError = error;
  }

  if (uploadResponse?.ok) {
    void triggerFinalizeUpload();
    return objectUrlForKey(key);
  }

  let finalizeResponse: Response | undefined;
  if (didSendFullPayload || uploadResponse) {
    finalizeResponse = await fetch(`${PATH_API_PRESIGNED_URL}/${encodeURIComponent(key)}`, {
      method: 'POST',
      signal: abortSignal,
    }).catch(() => undefined);
  }

  if (uploadResponse && !uploadResponse.ok && !finalizeResponse?.ok) {
    const exists = await driveObjectExists(key).catch(() => false);
    if (exists) {
      void triggerFinalizeUpload();
      return objectUrlForKey(key);
    }
    throw new Error(await uploadResponse.text() || 'Upload failed.');
  }

  if (didSendFullPayload) {
    const exists = await driveObjectExists(key).catch(() => false);
    if (exists) {
      void triggerFinalizeUpload();
      return objectUrlForKey(key);
    }
  }

  if (!finalizeResponse?.ok) {
    const exists = await driveObjectExists(key).catch(() => false);
    if (exists) {
      void triggerFinalizeUpload();
      return objectUrlForKey(key);
    }
    const data = await finalizeResponse?.json().catch(() => ({} as { error?: string }));
    if (uploadError) {
      throw uploadError;
    }
    throw new Error(data?.error || 'Unable to finalize Drive upload.');
  }
  return objectUrlForKey(key);
};

export const driveList = async (prefix: string, limit = 1000) => {
  const search = new URLSearchParams({
    projectId: DRIVE_PROJECT_ID,
    bucket: DRIVE_BUCKET,
    prefix,
    limit: String(limit),
  });
  const response = await fetchWithTimeout(`${DRIVE_API_BASE_URL}/api/v1/storage/list?${search.toString()}`, {
    headers: headers(),
    cache: 'no-store',
  }, DRIVE_LIST_TIMEOUT_MS);
  if (!response.ok) {
    throw new Error(await readDriveError(response, 'Unable to list Drive objects.'));
  }
  const data = await response.json() as {
    objects?: Array<{ url: string; fileName: string; uploadedAt?: string | null; size?: number }>
  };
  return (data.objects || []).map(item => ({
    url: item.url,
    fileName: item.fileName,
    uploadedAt: item.uploadedAt ? new Date(item.uploadedAt) : undefined,
    size: typeof item.size === 'number' ? formatBytes(item.size) : undefined,
  }));
};

export const drivePut = async (file: Buffer, fileName: string) => {
  const bytes = new Uint8Array(
    file.buffer as ArrayBuffer,
    file.byteOffset,
    file.byteLength,
  );
  const response = await fetchWithTimeout(`${DRIVE_API_BASE_URL}/api/v1/storage/object/${fileName.split('/').map(encodeURIComponent).join('/')}`,
    {
      method: 'PUT',
      headers: {
        ...headers(),
        'Content-Type': 'application/octet-stream',
      },
      body: bytes,
    }, DRIVE_MUTATION_TIMEOUT_MS);
  if (!response.ok) {
    throw new Error(await readDriveError(response, 'Unable to upload Drive object.'));
  }
  const data = await response.json() as { url: string };
  return data.url;
};

export const driveDelete = async (url: string) => {
  const key = driveKeyFromUrl(url);
  const response = await fetchWithTimeout(`${DRIVE_API_BASE_URL}/api/v1/storage/object/${key.split('/').map(encodeURIComponent).join('/')}`, {
    method: 'DELETE',
    headers: headers(),
  }, DRIVE_MUTATION_TIMEOUT_MS);
  if (!response.ok) {
    throw new Error(await readDriveError(response, 'Unable to delete Drive object.'));
  }
};

export const driveCopy = async (originUrl: string, destinationFileName: string) => {
  const response = await fetchWithTimeout(`${DRIVE_API_BASE_URL}/api/v1/storage/copy`, {
    method: 'POST',
    headers: {
      ...headers(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      projectId: DRIVE_PROJECT_ID,
      bucket: DRIVE_BUCKET,
      fromKey: driveKeyFromUrl(originUrl),
      toKey: destinationFileName,
    }),
  }, DRIVE_MUTATION_TIMEOUT_MS);
  if (!response.ok) {
    throw new Error(await readDriveError(response, 'Unable to copy Drive object.'));
  }
  const data = await response.json() as { url: string };
  return data.url;
};

export const driveMove = async (originUrl: string, destinationFileName: string) => {
  const response = await fetchWithTimeout(`${DRIVE_API_BASE_URL}/api/v1/storage/move`, {
    method: 'POST',
    headers: {
      ...headers(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      projectId: DRIVE_PROJECT_ID,
      bucket: DRIVE_BUCKET,
      fromKey: driveKeyFromUrl(originUrl),
      toKey: destinationFileName,
    }),
  }, DRIVE_MUTATION_TIMEOUT_MS);
  if (!response.ok) {
    throw new Error(await readDriveError(response, 'Unable to move Drive object.'));
  }
  const data = await response.json() as { url: string };
  return data.url;
};

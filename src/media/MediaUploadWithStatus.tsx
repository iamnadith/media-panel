'use client';

import MediaInput from '../components/MediaInput';
import { clsx } from 'clsx/lite';
import { useAppState } from '@/app/AppState';
import {
  RefObject,
  useRef,
  useEffect,
  useCallback,
} from 'react';
import Spinner from '@/components/Spinner';
import ResponsiveText from '@/components/primitives/ResponsiveText';
import { useAppText } from '@/i18n/state/client';
import { uploadMediaFromClient } from './storage';
import { ClientUploadItem } from '@/admin/upload';
import {
  registerUploadAbortController,
  registerUploadRetryHandler,
  unregisterUploadAbortController,
  unregisterUploadRetryHandler,
} from '@/admin/upload/cancel';
import type { UploadProgressEvent } from '@vercel/blob';

const deriveTitleFromFileName = (fileName?: string) =>
  fileName
    ?.replace(/\.[^/.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

let clientUploadQueue: Promise<unknown> = Promise.resolve();
const MAX_CLIENT_UPLOAD_RETRIES = 2;
const MAX_UPLOAD_HINT_RETRIES = 3;
const RETRYABLE_UPLOAD_ERROR_PATTERNS = [
  /timed out/i,
  /stalled/i,
  /network/i,
  /upload failed before storage returned/i,
  /unable to create presigned upload url/i,
  /unable to generate upload url/i,
];

const isRetryableUploadError = (error: unknown) => {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return false;
  }
  const message = error instanceof Error
    ? error.message
    : String(error ?? '');
  return RETRYABLE_UPLOAD_ERROR_PATTERNS.some(pattern => pattern.test(message));
};

const sleep = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));

export default function MediaUploadWithStatus({
  inputRef,
  inputId,
  shouldResize: _shouldResize,
  onLastUpload,
  showStatusText = true,
  showButton = true,
  className,
  debug,
}: {
  inputRef?: RefObject<HTMLInputElement | null>
  inputId: string
  shouldResize: boolean
  onLastUpload?: () => Promise<void>
  showStatusText?: boolean
  showButton?: boolean
  className?: string
  debug?: boolean
}) {
  const {
    uploadState: {
      isUploading,
      uploadError,
      fileUploadName,
      fileUploadIndex,
      filesLength,
      debugDownload,
      uploadMetadataByUrl,
      clientUploads,
    },
    setUploadState,
  } = useAppState();

  const appText = useAppText();
  useEffect(() => {
    // Hide upload panel while button is shown
    if (showButton) {
      setUploadState?.({ hideUploadPanel: true });
      return () => { setUploadState?.({ hideUploadPanel: false }); };
    }
  }, [setUploadState, showButton]);

  const shouldResetUploadStateAfterPending = useRef(false);
  const uploadFinishFallbackTimer = useRef<number | undefined>(undefined);
  const clientUploadsRef = useRef(clientUploads);

  useEffect(() => {
    clientUploadsRef.current = clientUploads;
  }, [clientUploads]);

  const setClientUploads = useCallback((
    clientUploadsUpdated:
      ClientUploadItem[] |
      ((clientUploads: ClientUploadItem[]) => ClientUploadItem[]),
  ) => {
    setUploadState?.(uploadState => {
      const updatedClientUploads = typeof clientUploadsUpdated === 'function'
        ? clientUploadsUpdated(uploadState.clientUploads)
        : clientUploadsUpdated;
      clientUploadsRef.current = updatedClientUploads;
      return { clientUploads: updatedClientUploads };
    });
  }, [setUploadState]);

  const updateClientUpload = useCallback((
    id: string,
    update: Partial<(typeof clientUploads)[number]>,
  ) => {
    setClientUploads(currentClientUploads =>
      currentClientUploads.map(upload =>
        upload.id === id
          ? {
            ...upload,
            ...update,
            updatedAt: Date.now(),
            ...typeof update.progress === 'number' && {
              progress:
                upload.status === 'uploading' || update.status === 'uploading'
                  ? Math.max(upload.progress, update.progress)
                  : update.progress,
            },
          }
          : upload));
  }, [setClientUploads]);

  const startUploadProgressTicker = useCallback((id: string) => {
    const interval = window.setInterval(() => {
      const upload = clientUploadsRef.current.find(upload => upload.id === id);
      if (!upload || upload.status !== 'uploading') {
        window.clearInterval(interval);
        return;
      }
      const nextProgress = Math.min(0.9, upload.progress + 0.01);
      if (nextProgress > upload.progress) {
        updateClientUpload(id, { progress: nextProgress });
      }
    }, 300);
    return () => window.clearInterval(interval);
  }, [updateClientUpload]);

  const isClientUploadActive = useCallback((id: string) =>
    clientUploadsRef.current.some(upload => upload.id === id),
  []);

  const resetFinishedUploadState = useCallback(() => {
    setUploadState?.({
      isUploading: false,
      uploadError: '',
      hideUploadPanel: false,
      fileUploadName: '',
      fileUploadIndex: 0,
      filesLength: 0,
      debugDownload: undefined,
    });
    shouldResetUploadStateAfterPending.current = false;
    if (uploadFinishFallbackTimer.current) {
      window.clearTimeout(uploadFinishFallbackTimer.current);
      uploadFinishFallbackTimer.current = undefined;
    }
  }, [setUploadState]);

  // Reset upload state when component unmounts
  // when not reset during route transition
  useEffect(() => {
    return () => {
      if (uploadFinishFallbackTimer.current) {
        window.clearTimeout(uploadFinishFallbackTimer.current);
      }
      if (shouldResetUploadStateAfterPending.current) {
        resetFinishedUploadState();
      }
    };
  }, [resetFinishedUploadState]);

  const uploadStatusText = filesLength > 1
    ? appText.utility.paginate(fileUploadIndex + 1, filesLength)
    : undefined;
  const isFinishing = shouldResetUploadStateAfterPending.current;

  return (
    <>
      <div className={clsx(
      'flex items-center gap-4',
      className,
    )}>
      <div className={clsx(
        showButton ? 'flex' : 'hidden',
        'items-center',
      )}>
        <MediaInput
          ref={inputRef}
          id={inputId}
          shouldResize={false}
          disabled={isFinishing}
          onStart={() => {
            setUploadState?.({
              isUploading: true,
              uploadError: '',
              hideUploadPanel: showButton,
            });
          }}
          onFilesSelected={files => {
            setClientUploads(currentClientUploads => [
              ...currentClientUploads,
              ...files.map(({ id, file, previewUrl }) => ({
                id,
                fileName: file.name,
                previewUrl,
                createdAt: Date.now(),
                updatedAt: Date.now(),
                progress: 0,
                status: 'queued' as const,
                statusMessage: 'Queued',
                retryCount: 0,
              })),
            ]);
            setUploadState?.({
              isUploading: true,
              uploadError: '',
              filesLength: files.length,
              hideUploadPanel: showButton,
            });
          }}
          onBlobReady={async ({
            blob,
            clientUploadId,
            extension, 
            isLastBlob,
            mediaType,
            originalFileName,
          }) => {
            const enqueueUpload = (upload: () => Promise<unknown>) => {
              const queuedUpload = clientUploadQueue
                .catch(() => undefined)
                .then(upload);
              clientUploadQueue = queuedUpload;
              return queuedUpload;
            };
            const runQueuedUpload = async () => {
              if (!isClientUploadActive(clientUploadId)) {
                return;
              }
              if (debug) {
                setUploadState?.({
                  isUploading: false,
                  uploadError: '',
                  debugDownload: {
                    href: URL.createObjectURL(blob),
                    fileName: `debug.${extension}`,
                  },
                });
                return;
              }

              const resolvedOriginalFileName = originalFileName;
              const resolvedExtension = extension;

              while (isClientUploadActive(clientUploadId)) {
                updateClientUpload(clientUploadId, {
                  progress: 0.01,
                  status: 'uploading',
                  statusMessage: 'Uploading',
                });
                const stopUploadProgressTicker =
                  startUploadProgressTicker(clientUploadId);

                try {
                  const { url } = await uploadMediaFromClient(
                    blob,
                    {
                      extension: resolvedExtension,
                      mediaType,
                      originalFileName: resolvedOriginalFileName,
                      abortSignal: (() => {
                        const controller = new AbortController();
                        registerUploadAbortController(clientUploadId, controller);
                        return controller.signal;
                      })(),
                      onUploadProgress: ({ percentage }: UploadProgressEvent) => {
                        if (!isClientUploadActive(clientUploadId)) {
                          return;
                        }
                        const normalizedProgress = percentage > 1
                          ? percentage / 100
                          : percentage;
                        const isFinalizingUpload = normalizedProgress >= 0.999;
                        updateClientUpload(clientUploadId, {
                          progress: isFinalizingUpload
                            ? 0.99
                            : normalizedProgress,
                          status: 'uploading',
                          statusMessage: isFinalizingUpload
                            ? 'Finalizing upload'
                            : 'Uploading',
                        });
                      },
                    },
                  );

                  unregisterUploadRetryHandler(clientUploadId);
                  for (let attempt = 0; attempt < MAX_UPLOAD_HINT_RETRIES; attempt += 1) {
                    try {
                      const response = await fetch('/api/processing/upload-hint', {
                        method: 'POST',
                        headers: {
                          'Content-Type': 'application/json',
                        },
                        body: JSON.stringify({
                          url,
                          originalFileName: resolvedOriginalFileName,
                          title: deriveTitleFromFileName(resolvedOriginalFileName),
                        }),
                      });
                      if (!response.ok) {
                        throw new Error('Unable to persist upload registration hint');
                      }
                      break;
                    } catch (error) {
                      if (attempt === MAX_UPLOAD_HINT_RETRIES - 1) {
                        console.error('Failed to persist upload registration hint', error);
                        break;
                      }
                      await sleep((attempt + 1) * 1000);
                    }
                  }
                  setUploadState?.({
                    fileUploadName: resolvedOriginalFileName,
                  });
                  setUploadState?.(uploadState => {
                    const updatedClientUploads = uploadState.clientUploads.map(upload =>
                      upload.id === clientUploadId
                        ? {
                          ...upload,
                          uploadedUrl: url,
                          progress: 1,
                          status: 'processing' as const,
                          statusMessage: 'Queued for background registration',
                          updatedAt: Date.now(),
                        }
                        : upload);
                    clientUploadsRef.current = updatedClientUploads;
                    const hasActiveBrowserUploads = updatedClientUploads.some(upload =>
                      upload.status === 'queued' ||
                      upload.status === 'uploading');
                    return {
                      clientUploads: updatedClientUploads,
                      uploadMetadataByUrl: {
                        ...(uploadState.uploadMetadataByUrl ?? {}),
                        [url]: {
                          title: deriveTitleFromFileName(resolvedOriginalFileName),
                          originalFileName: resolvedOriginalFileName,
                        },
                      },
                      isUploading: hasActiveBrowserUploads,
                      uploadError: '',
                      fileUploadName: hasActiveBrowserUploads
                        ? uploadState.fileUploadName
                        : '',
                      fileUploadIndex: hasActiveBrowserUploads
                        ? uploadState.fileUploadIndex
                        : 0,
                      filesLength: hasActiveBrowserUploads
                        ? uploadState.filesLength
                        : 0,
                    };
                  });
                  void url;
                  void fetch('/api/processing/trigger', {
                    method: 'POST',
                    cache: 'no-store',
                  }).catch(error => {
                    console.error('Immediate processing trigger failed', error);
                  });
                  if (isLastBlob) {
                    void onLastUpload?.().catch(error => {
                      console.error('Upload completion callback failed', error);
                    });
                  }
                  return;
                } catch (error) {
                  console.error(error);
                  const currentUpload = clientUploadsRef.current.find(upload =>
                    upload.id === clientUploadId);
                  const retryCount = currentUpload?.retryCount ?? 0;
                  if (
                    isRetryableUploadError(error) &&
                    retryCount < MAX_CLIENT_UPLOAD_RETRIES
                  ) {
                    const nextRetryCount = retryCount + 1;
                    updateClientUpload(clientUploadId, {
                      status: 'queued',
                      statusMessage:
                        `Retrying upload (${nextRetryCount}/${MAX_CLIENT_UPLOAD_RETRIES})`,
                      retryCount: nextRetryCount,
                      progress: Math.max(currentUpload?.progress ?? 0, 0.01),
                    });
                    setUploadState?.({
                      isUploading: true,
                      uploadError: '',
                    });
                    await new Promise(resolve => {
                      window.setTimeout(resolve, nextRetryCount * 1200);
                    });
                    continue;
                  }
                  updateClientUpload(clientUploadId, {
                    status: 'error',
                    statusMessage: error instanceof Error ? error.message : String(error),
                    retryCount,
                  });
                  setUploadState?.(uploadState => ({
                    isUploading: uploadState.clientUploads.some(upload =>
                      upload.id !== clientUploadId &&
                      (
                        upload.status === 'queued' ||
                        upload.status === 'uploading'
                      )),
                    uploadError: error instanceof Error ? error.message : String(error),
                  }));
                  return;
                } finally {
                  stopUploadProgressTicker?.();
                  unregisterUploadAbortController(clientUploadId);
                }
              }
            };
            registerUploadRetryHandler(clientUploadId, () => {
              updateClientUpload(clientUploadId, {
                status: 'queued',
                statusMessage: 'Queued',
                retryCount: 0,
                progress: 0,
              });
              setUploadState?.({
                isUploading: true,
                uploadError: '',
              });
              void enqueueUpload(runQueuedUpload);
            });
            return enqueueUpload(runQueuedUpload);
          }}
          showButton={showButton}
          debug={debug}
        />
      </div>
      {showStatusText && <div className={clsx(
        'flex items-center gap-4 overflow-hidden',
      )}>
        {isUploading && !showButton &&
          <Spinner
            className="text-dim translate-y-[1px]"
            color="text"
            size={14}
          />}
        {uploadError
          ? <span className="text-error">
            {uploadError}
          </span>
          : <span className="truncate">
            {isUploading
              ? isFinishing
                ? <>
                  {appText.utility.finishing}
                </>
                : <>
                  {!showButton && uploadStatusText
                    ? <>
                      <ResponsiveText shortText={uploadStatusText}>
                        {appText.utility.uploading} {uploadStatusText}
                      </ResponsiveText>
                      {': '}
                      {fileUploadName}
                    </>
                    : <ResponsiveText shortText={fileUploadName}>
                      {appText.utility.uploading} {fileUploadName}
                    </ResponsiveText>}
                </>
              : !showButton && <>Initializing</>}
          </span>}
      </div>}
      {debug && debugDownload &&
        <a
          className="block"
          href={debugDownload.href}
          download={debugDownload.fileName}
        >
          Download
        </a>}
      </div>
    </>
  );
};

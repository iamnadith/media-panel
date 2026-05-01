'use client';

import { useRouter } from 'next/navigation';
import MediaInput from '../components/MediaInput';
import { clsx } from 'clsx/lite';
import { useAppState } from '@/app/AppState';
import {
  RefObject,
  useTransition,
  useRef,
  useEffect,
  useCallback,
} from 'react';
import Spinner from '@/components/Spinner';
import ResponsiveText from '@/components/primitives/ResponsiveText';
import { useAppText } from '@/i18n/state/client';
import { uploadMediaFromClient } from './storage';
import { UploadMetadata } from '@/admin/upload';
import {
  registerUploadAbortController,
  unregisterUploadAbortController,
} from '@/admin/upload/cancel';
import type { UploadProgressEvent } from '@vercel/blob';
import { addUploadsAction } from './actions';
import {
  generateLocalNaivePostgresString,
  generateLocalPostgresString,
} from '@/utility/date';
import { readStreamableValue } from '@ai-sdk/rsc';
import {
  clearAutoAddProcessingUrl,
  isAutoAddProcessingUrl,
  markAutoAddProcessingUrl,
} from '@/admin/upload/auto-add';

const deriveTitleFromFileName = (fileName?: string) =>
  fileName
    ?.replace(/\.[^/.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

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

  const router = useRouter();

  useEffect(() => {
    // Hide upload panel while button is shown
    if (showButton) {
      setUploadState?.({ hideUploadPanel: true });
      return () => { setUploadState?.({ hideUploadPanel: false }); };
    }
  }, [setUploadState, showButton]);

  const shouldResetUploadStateAfterPending = useRef(false);
  const uploadFinishFallbackTimer = useRef<number | undefined>(undefined);
  const uploadMetadataByUrlRef =
    useRef<Record<string, UploadMetadata | undefined>>(uploadMetadataByUrl);
  const clientUploadsRef = useRef(clientUploads);
  const uploadQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    uploadMetadataByUrlRef.current = uploadMetadataByUrl;
  }, [uploadMetadataByUrl]);
  useEffect(() => {
    clientUploadsRef.current = clientUploads;
  }, [clientUploads]);

  const setClientUploads = useCallback((clientUploadsUpdated: typeof clientUploads) => {
    clientUploadsRef.current = clientUploadsUpdated;
    setUploadState?.({ clientUploads: clientUploadsUpdated });
  }, [setUploadState]);

  const updateClientUpload = useCallback((
    id: string,
    update: Partial<(typeof clientUploads)[number]>,
  ) => {
    setClientUploads(clientUploadsRef.current.map(upload =>
      upload.id === id ? { ...upload, ...update } : upload,
    ));
  }, [setClientUploads]);

  const startUploadProgressTicker = useCallback((id: string) => {
    const interval = window.setInterval(() => {
      const upload = clientUploadsRef.current.find(upload => upload.id === id);
      if (!upload || upload.status !== 'uploading') {
        window.clearInterval(interval);
        return;
      }
      const nextProgress = Math.min(
        0.95,
        Math.max(upload.progress, upload.progress + 0.015),
      );
      if (nextProgress > upload.progress) {
        updateClientUpload(id, { progress: nextProgress });
      }
    }, 400);
    return () => window.clearInterval(interval);
  }, [updateClientUpload]);

  const isClientUploadActive = useCallback((id: string) =>
    clientUploadsRef.current.some(upload => upload.id === id),
  []);

  const removeFinishedClientUpload = useCallback((
    id: string,
    url: string,
  ) => {
    const remainingClientUploads = clientUploadsRef.current.filter(upload =>
      upload.id !== id);
    const { [url]: _processed, ...remainingMetadata } =
      uploadMetadataByUrlRef.current;
    uploadMetadataByUrlRef.current = remainingMetadata;
    setClientUploads(remainingClientUploads);
    setUploadState?.({
      uploadMetadataByUrl: remainingMetadata,
      isUploading: remainingClientUploads.some(upload =>
        upload.status === 'queued' || upload.status === 'uploading'),
    });
  }, [setClientUploads, setUploadState]);

  const processUploadedClientMedia = useCallback(async ({
    id,
    url,
    originalFileName,
  }: {
    id: string
    url: string
    originalFileName: string
  }) => {
    if (isAutoAddProcessingUrl(url)) {
      return;
    }

    const metadata = uploadMetadataByUrlRef.current[url];
    const uploadTitle = metadata?.title ?? deriveTitleFromFileName(originalFileName);
    const uploadOriginalFileName =
      metadata?.originalFileName ?? originalFileName;

    markAutoAddProcessingUrl(url);
    updateClientUpload(id, {
      status: 'processing',
      statusMessage: 'Processing',
      progress: 1,
      uploadedUrl: url,
    });

    try {
      const stream = await addUploadsAction({
        uploadUrls: [url],
        uploadTitles: [uploadTitle ?? ''],
        uploadOriginalFileNames: [uploadOriginalFileName],
        uploadOverwriteMediaIds: [metadata?.overwriteMediaId],
        uploadOverwriteTargetUrls: [metadata?.overwriteTargetUrls],
        uploadPreferredFileNameBases: [metadata?.preferredFileNameBase],
        takenAtLocal: generateLocalPostgresString(),
        takenAtNaiveLocal: generateLocalNaivePostgresString(),
        shouldRevalidateAllKeysAndPaths: true,
      });

      for await (const data of readStreamableValue(stream)) {
        if (!isClientUploadActive(id)) {
          return;
        }
        if (data?.url === url) {
          updateClientUpload(id, {
            status: data.status === 'error' ? 'error' : 'processing',
            statusMessage: data.statusMessage ?? 'Processing',
            progress: data.progress ?? 1,
          });
        }
      }

      clearAutoAddProcessingUrl(url);
      updateClientUpload(id, {
        status: 'processing',
        statusMessage: 'Added',
        progress: 1,
      });
      await new Promise(resolve => window.setTimeout(resolve, 250));
      removeFinishedClientUpload(id, url);
      router.refresh();
    } catch (error: any) {
      clearAutoAddProcessingUrl(url);
      if (!isClientUploadActive(id)) {
        return;
      }
      const message = error?.message || 'Processing failed';
      updateClientUpload(id, {
        status: 'error',
        statusMessage: message,
      });
      setUploadState?.({
        isUploading: clientUploadsRef.current.some(upload =>
          upload.id !== id &&
          (
            upload.status === 'queued' ||
            upload.status === 'uploading' ||
            upload.status === 'processing'
          )),
        uploadError: message,
      });
    }
  }, [
    isClientUploadActive,
    removeFinishedClientUpload,
    router,
    setUploadState,
    updateClientUpload,
  ]);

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

  // Only reset upload state after route transition completes
  useEffect(() => {
    if (!isPending && shouldResetUploadStateAfterPending.current) {
      const resetTimer = window.setTimeout(resetFinishedUploadState, 0);
      return () => window.clearTimeout(resetTimer);
    }
  }, [isPending, resetFinishedUploadState]);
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

  const finishUploadWithRefresh = useCallback(() => {
    shouldResetUploadStateAfterPending.current = true;
    startTransition(() => {
      router.refresh();
    });
    uploadFinishFallbackTimer.current = window.setTimeout(() => {
      if (shouldResetUploadStateAfterPending.current) {
        resetFinishedUploadState();
      }
    }, 3000);
  }, [resetFinishedUploadState, router, startTransition]);

  const uploadStatusText = filesLength > 1
    ? appText.utility.paginate(fileUploadIndex + 1, filesLength)
    : undefined;
  const isFinishing = isPending && shouldResetUploadStateAfterPending.current;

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
            setClientUploads([
              ...clientUploadsRef.current,
              ...files.map(({ id, file, previewUrl }) => ({
                id,
                fileName: file.name,
                previewUrl,
                createdAt: Date.now(),
                progress: 0,
                status: 'queued' as const,
                statusMessage: 'Queued',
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
            } else {
              const resolvedOriginalFileName = originalFileName;
              const resolvedExtension = extension;
              if (!isClientUploadActive(clientUploadId)) {
                return;
              }
              updateClientUpload(clientUploadId, {
                progress: 0.01,
                status: 'uploading',
                statusMessage: 'Uploading',
              });
              const stopUploadProgressTicker =
                startUploadProgressTicker(clientUploadId);
              return uploadMediaFromClient(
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
                    updateClientUpload(clientUploadId, {
                      progress: normalizedProgress,
                      status: 'uploading',
                      statusMessage: 'Uploading',
                    });
                  },
                },
              )
                .then(async ({ url }) => {
                  if (!isClientUploadActive(clientUploadId)) {
                    return;
                  }
                  setUploadState?.({
                    fileUploadName: resolvedOriginalFileName,
                  });
                  uploadMetadataByUrlRef.current = {
                    ...uploadMetadataByUrlRef.current,
                    [url]: {
                      title: deriveTitleFromFileName(resolvedOriginalFileName),
                      originalFileName: resolvedOriginalFileName,
                    },
                  };
                  setUploadState?.({
                    uploadMetadataByUrl: uploadMetadataByUrlRef.current,
                  });
                  updateClientUpload(clientUploadId, {
                    progress: 1,
                    status: 'processing',
                    statusMessage: 'Processing',
                    uploadedUrl: url,
                  });
                  router.refresh();
                  await processUploadedClientMedia({
                    id: clientUploadId,
                    url,
                    originalFileName: resolvedOriginalFileName,
                  });
                  if (isLastBlob) {
                    await onLastUpload?.();
                    setUploadState?.({ isUploading: false });
                    finishUploadWithRefresh();
                  }
                })
                .catch(error => {
                  if (!isClientUploadActive(clientUploadId)) {
                    return;
                  }
                  console.error(error);
                  updateClientUpload(clientUploadId, {
                    status: 'error',
                    statusMessage: error.message,
                  });
                  setUploadState?.({
                    isUploading: false,
                    uploadError: error.message,
                  });
                })
                .finally(() => {
                  stopUploadProgressTicker?.();
                  unregisterUploadAbortController(clientUploadId);
                });
            }
            };
            const queuedUpload = uploadQueueRef.current
              .catch(() => undefined)
              .then(runQueuedUpload);
            uploadQueueRef.current = queuedUpload;
            return queuedUpload;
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

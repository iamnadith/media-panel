'use client';

import { usePathname, useRouter } from 'next/navigation';
import { PATH_ADMIN_UPLOADS } from '@/app/path';
import MediaInput from '../components/MediaInput';
import { clsx } from 'clsx/lite';
import { useAppState } from '@/app/AppState';
import {
  RefObject,
  useTransition,
  useRef,
  useEffect,
  useState,
  useCallback,
} from 'react';
import Spinner from '@/components/Spinner';
import ResponsiveText from '@/components/primitives/ResponsiveText';
import { useAppText } from '@/i18n/state/client';
import { uploadMediaFromClient } from './storage';
import {
  checkUploadConflictAction,
} from '@/media/actions';
import Modal from '@/components/Modal';
import LoaderButton from '@/components/primitives/LoaderButton';
import FieldsetWithStatus from '@/components/FieldsetWithStatus';
import { UploadMetadata } from '@/admin/upload';
import {
  registerUploadAbortController,
  unregisterUploadAbortController,
} from '@/admin/upload/cancel';
import { sanitizeStorageFileNameBase } from '@/platforms/storage';
import type { UploadProgressEvent } from '@vercel/blob';

type ConflictResolution =
  | {
    action: 'overwrite'
    overwriteMediaId?: string
    overwriteTargetUrls?: {
      url: string
      posterUrl?: string
      previewUrl?: string
    }
    preferredFileNameBase?: string
  }
  | { action: 'cancel' }
  | { action: 'skip' }
  | { action: 'overwriteAll' }
  | { action: 'rename', fileName: string, extension?: string };

type ConflictModalState = {
  fileName: string
  mediaType: 'photo' | 'video'
  extension?: string
  canOverwrite: boolean
  overwriteMediaId?: string
  overwriteTargetUrls?: {
    url: string
    posterUrl?: string
    previewUrl?: string
  }
  preferredFileNameBase?: string
  resolve: (resolution: ConflictResolution) => void
};

const deriveTitleFromFileName = (fileName?: string) =>
  fileName
    ?.replace(/\.[^/.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export default function MediaUploadWithStatus({
  inputRef,
  inputId,
  shouldResize,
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
    resetUploadState,
  } = useAppState();

  const appText = useAppText();

  const router = useRouter();

  const pathname = usePathname();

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
  const [isFinishingNavigation, setIsFinishingNavigation] = useState(false);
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
    setIsFinishingNavigation(false);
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

  const isFinishing = isFinishingNavigation;

  const finishUploadWithNavigation = useCallback((navigate: () => void) => {
    shouldResetUploadStateAfterPending.current = true;
    setIsFinishingNavigation(true);
    startTransition(navigate);
    uploadFinishFallbackTimer.current = window.setTimeout(() => {
      if (shouldResetUploadStateAfterPending.current) {
        resetFinishedUploadState();
      }
    }, 3000);
  }, [resetFinishedUploadState, startTransition]);

  const uploadStatusText = filesLength > 1
    ? appText.utility.paginate(fileUploadIndex + 1, filesLength)
    : undefined;

  const [conflictModalState, setConflictModalState] =
    useState<ConflictModalState>();
  const shouldOverwriteAllRef = useRef(false);
  const [isConflictRenameMode, setIsConflictRenameMode] = useState(false);
  const [conflictRenameInput, setConflictRenameInput] = useState('');
  const [conflictRenameError, setConflictRenameError] = useState('');
  const [conflictIsProcessing, setConflictIsProcessing] = useState(false);
  const conflictRenameInputRef = useRef<HTMLInputElement>(null);

  const awaitConflictDecision = useCallback(({
    fileName,
    mediaType,
    extension,
    canOverwrite,
    overwriteMediaId,
    overwriteTargetUrls,
  }: {
    fileName: string
    mediaType: 'photo' | 'video'
    extension?: string
    canOverwrite: boolean
    overwriteMediaId?: string
    overwriteTargetUrls?: {
      url: string
      posterUrl?: string
      previewUrl?: string
    }
  }) =>
    new Promise<ConflictResolution>(resolve => {
      setConflictRenameInput(fileName);
      setConflictRenameError('');
      setConflictIsProcessing(false);
      setIsConflictRenameMode(false);
      setConflictModalState({
        fileName,
        mediaType,
        extension,
        canOverwrite,
        overwriteMediaId,
        overwriteTargetUrls,
        preferredFileNameBase: sanitizeStorageFileNameBase(
          fileName.replace(/\.[^/.]+$/, ''),
        ),
        resolve,
      });
    }), []);

  const handleConflictResolve = useCallback((resolution: ConflictResolution) => {
    setConflictModalState(previous => {
      previous?.resolve(resolution);
      return undefined;
    });
    setConflictRenameInput('');
    setConflictRenameError('');
    setIsConflictRenameMode(false);
    setConflictIsProcessing(false);
  }, []);

  useEffect(() => {
    if (isConflictRenameMode) {
      requestAnimationFrame(() => {
        conflictRenameInputRef.current?.focus();
        conflictRenameInputRef.current?.select();
      });
    }
  }, [isConflictRenameMode]);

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
          shouldResize={shouldResize}
          disabled={isFinishing}
          onStart={() => {
            setUploadState?.({
              isUploading: true,
              uploadError: '',
              hideUploadPanel: showButton,
            });
            if (pathname !== PATH_ADMIN_UPLOADS) {
              router.push(PATH_ADMIN_UPLOADS);
            }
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
            if (pathname !== PATH_ADMIN_UPLOADS) {
              router.push(PATH_ADMIN_UPLOADS);
            }
            window.scrollTo({ top: 0, behavior: 'smooth' });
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
              let resolvedOriginalFileName = originalFileName;
              let resolvedExtension = extension;
              let overwriteMetadataForThisUpload: UploadMetadata | undefined;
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
              if (resolvedOriginalFileName) {
                try {
                  const conflictResponse = await checkUploadConflictAction({
                    originalFileName: resolvedOriginalFileName,
                    mediaType,
                    extension: resolvedExtension,
                  });
                  if (conflictResponse?.exists) {
                    if (shouldOverwriteAllRef.current && conflictResponse?.existingMediaId) {
                      overwriteMetadataForThisUpload = {
                        overwriteMediaId: conflictResponse.existingMediaId,
                        overwriteTargetUrls: conflictResponse?.existingUrl
                          ? {
                            url: conflictResponse.existingUrl,
                            posterUrl: conflictResponse.existingPosterUrl,
                            previewUrl: conflictResponse.existingPreviewUrl,
                          }
                          : undefined,
                        preferredFileNameBase: sanitizeStorageFileNameBase(
                          (resolvedOriginalFileName || '').replace(/\.[^/.]+$/, ''),
                        ),
                      } as UploadMetadata;
                    } else {
                      const decision = await awaitConflictDecision({
                        fileName: resolvedOriginalFileName,
                        mediaType,
                        extension: resolvedExtension,
                        canOverwrite: Boolean(conflictResponse?.existingMediaId),
                        overwriteMediaId: conflictResponse?.existingMediaId,
                        overwriteTargetUrls: conflictResponse?.existingUrl
                          ? {
                            url: conflictResponse.existingUrl,
                            posterUrl: conflictResponse.existingPosterUrl,
                            previewUrl: conflictResponse.existingPreviewUrl,
                          }
                          : undefined,
                      });
                      if (decision.action === 'cancel' || decision.action === 'skip') {
                        const upload = clientUploadsRef.current.find(upload =>
                          upload.id === clientUploadId);
                        if (upload?.previewUrl.startsWith('blob:')) {
                          URL.revokeObjectURL(upload.previewUrl);
                        }
                        setClientUploads(clientUploadsRef.current.filter(upload =>
                          upload.id !== clientUploadId));
                        return;
                      }
                      if (decision.action === 'overwriteAll') {
                        if (conflictResponse?.existingMediaId) {
                          shouldOverwriteAllRef.current = true;
                          overwriteMetadataForThisUpload = {
                            overwriteMediaId: conflictResponse.existingMediaId,
                            overwriteTargetUrls: conflictResponse?.existingUrl
                              ? {
                                url: conflictResponse.existingUrl,
                                posterUrl: conflictResponse.existingPosterUrl,
                                previewUrl: conflictResponse.existingPreviewUrl,
                              }
                              : undefined,
                            preferredFileNameBase: sanitizeStorageFileNameBase(
                              (resolvedOriginalFileName || '').replace(/\.[^/.]+$/, ''),
                            ),
                          } as UploadMetadata;
                        }
                      }
                      if (decision.action === 'rename') {
                        resolvedOriginalFileName = decision.fileName;
                        resolvedExtension = decision.extension ?? resolvedExtension;
                        setUploadState?.({ fileUploadName: resolvedOriginalFileName });
                      }
                      if (decision.action === 'overwrite') {
                        if (decision.overwriteMediaId) {
                          overwriteMetadataForThisUpload = {
                            overwriteMediaId: decision.overwriteMediaId,
                            overwriteTargetUrls: decision.overwriteTargetUrls,
                            preferredFileNameBase: decision.preferredFileNameBase,
                          };
                        } else {
                          console.warn('Overwrite requested but no target photo found; falling back to rename prompt.');
                          setUploadState?.({ isUploading: false, uploadError: 'Unable to locate existing post to overwrite.' });
                          resetUploadState?.();
                          return;
                        }
                      }
                      // Overwrite continues
                    }
                  }
                } catch (conflictError) {
                  console.error('Failed to check for existing media before upload', conflictError);
                }
              }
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
                      ...overwriteMetadataForThisUpload,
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
                  if (isLastBlob) {
                    await onLastUpload?.();
                    shouldResetUploadStateAfterPending.current = true;
                    if (pathname === PATH_ADMIN_UPLOADS) {
                      setUploadState?.({ isUploading: false });
                      router.refresh();
                      window.setTimeout(resetFinishedUploadState, 500);
                    } else {
                      finishUploadWithNavigation(() => {
                        router.push(PATH_ADMIN_UPLOADS);
                      });
                    }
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
      {conflictModalState &&
        <Modal
          onClose={() => handleConflictResolve({ action: 'cancel' })}
          fast
        >
          <div className="p-4 sm:p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold">
                Media already exists
              </h2>
              <p className="text-sm text-dim">
                {isConflictRenameMode
                  ? 'Update the file name below or go back to choose another option.'
                  : `Media named "${conflictModalState.fileName}" is already in storage. Choose how you want to continue.`}
              </p>
            </div>
            {isConflictRenameMode
              ? <div className="space-y-3">
                <FieldsetWithStatus
                  label="File name"
                  value={conflictRenameInput}
                  onChange={setConflictRenameInput}
                  error={conflictRenameError}
                  inputRef={conflictRenameInputRef}
                  placeholder="Enter file name with extension"
                />
                <div className="flex flex-col sm:flex-row justify-end gap-2">
                  <LoaderButton
                    onClick={() => {
                      setIsConflictRenameMode(false);
                      setConflictRenameError('');
                    }}
                    disabled={conflictIsProcessing}
                  >
                    Back
                  </LoaderButton>
                  <LoaderButton
                    primary
                    isLoading={conflictIsProcessing}
                    onClick={async () => {
                      if (!conflictModalState) { return; }
                      const trimmed = conflictRenameInput.trim();
                      if (!trimmed) {
                        setConflictRenameError('File name is required.');
                        return;
                      }
                      const hasExtension = trimmed.includes('.');
                      const fallbackExtension =
                        conflictModalState.extension ?? 'mp4';
                      const extensionFromName = hasExtension
                        ? trimmed.split('.').pop()?.toLowerCase()
                        : undefined;
                      const finalExtension = (extensionFromName ?? fallbackExtension)?.toLowerCase();
                      if (!finalExtension) {
                        setConflictRenameError('A file extension is required.');
                        return;
                      }
                      const nameWithoutExtension = hasExtension
                        ? trimmed.slice(0, trimmed.length - (extensionFromName?.length ?? 0) - 1)
                        : trimmed;
                      if (!nameWithoutExtension) {
                        setConflictRenameError('Enter a file name before the extension.');
                        return;
                      }
                      const baseName = `${nameWithoutExtension}.${finalExtension}`;
                      setConflictIsProcessing(true);
                      try {
                        const renamedConflict = await checkUploadConflictAction({
                          originalFileName: baseName,
                          mediaType: conflictModalState.mediaType,
                          extension: finalExtension,
                        });
                        if (renamedConflict?.exists) {
                          setConflictRenameError('Media with this name already exists. Choose another name.');
                          setConflictIsProcessing(false);
                          return;
                        }
                        handleConflictResolve({
                          action: 'rename',
                          fileName: baseName,
                          extension: finalExtension,
                        });
                      } catch (error) {
                        console.error('Failed to verify renamed upload', error);
                        setConflictRenameError('Unable to verify the file name. Try again.');
                        setConflictIsProcessing(false);
                      }
                    }}
                  >
                    Upload with new name
                  </LoaderButton>
                </div>
              </div>
              : <div className="flex flex-col gap-2">
                {/* Primary actions */}
                <div className="flex justify-end gap-2">
                  <LoaderButton
                    primary
                    onClick={() => handleConflictResolve({ action: 'overwriteAll' })}
                    disabled={!conflictModalState.canOverwrite}
                    tooltip={!conflictModalState.canOverwrite
                      ? 'No existing post found to overwrite'
                      : 'Apply overwrite to all remaining conflicts'}
                  >
                    Overwrite all remaining
                  </LoaderButton>
                  <LoaderButton
                    primary
                    onClick={() => handleConflictResolve({
                      action: 'overwrite',
                      overwriteMediaId: conflictModalState.overwriteMediaId,
                      overwriteTargetUrls: conflictModalState.overwriteTargetUrls,
                      preferredFileNameBase: conflictModalState.preferredFileNameBase,
                    })}
                    disabled={!conflictModalState.canOverwrite}
                    tooltip={!conflictModalState.canOverwrite
                      ? 'No existing post found to overwrite'
                      : undefined}
                  >
                    Overwrite current file
                  </LoaderButton>
                </div>
                {/* Secondary actions */}
                <div className="flex justify-end gap-2">
                  <LoaderButton
                    onClick={() => {
                      setIsConflictRenameMode(true);
                      setConflictRenameError('');
                    }}
                  >
                    Upload with new name
                  </LoaderButton>
                  <LoaderButton
                    onClick={() => handleConflictResolve({ action: 'skip' })}
                  >
                    Skip this file
                  </LoaderButton>
                  <LoaderButton
                    onClick={() => handleConflictResolve({ action: 'cancel' })}
                  >
                    Cancel
                  </LoaderButton>
                </div>
              </div>}
          </div>
        </Modal>}
    </>
  );
};

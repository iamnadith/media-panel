'use client';

import { usePathname, useRouter } from 'next/navigation';
import { PATH_ADMIN_UPLOADS, pathForAdminUploadUrl } from '@/app/path';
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
import { checkUploadConflictAction } from '@/photo/actions';
import Modal from '@/components/Modal';
import LoaderButton from '@/components/primitives/LoaderButton';
import FieldsetWithStatus from '@/components/FieldsetWithStatus';
import { UploadMetadata } from '@/admin/upload';
import { sanitizeStorageFileNameBase } from '@/platforms/storage';

type ConflictResolution =
  | {
    action: 'overwrite'
    overwritePhotoId?: string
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
  extension?: string
  canOverwrite: boolean
  overwritePhotoId?: string
  overwriteTargetUrls?: {
    url: string
    posterUrl?: string
    previewUrl?: string
  }
  preferredFileNameBase?: string
  resolve: (resolution: ConflictResolution) => void
};

export default function PhotoUploadWithStatus({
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
  const [isPending, startTransition] = useTransition();
  // Only reset upload state after route transition completes
  useEffect(() => {
    if (!isPending && shouldResetUploadStateAfterPending.current) {
      resetUploadState?.();
      shouldResetUploadStateAfterPending.current = false;
    }
  }, [isPending, resetUploadState]);
  // Reset upload state when component unmounts
  // when not reset during route transition
  useEffect(() => {
    return () => {
      if (shouldResetUploadStateAfterPending.current) {
        resetUploadState?.();
      }
    };
  }, [resetUploadState]);

  const isFinishing = isPending && shouldResetUploadStateAfterPending.current;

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
    extension,
    canOverwrite,
    overwritePhotoId,
    overwriteTargetUrls,
  }: {
    fileName: string
    extension?: string
    canOverwrite: boolean
    overwritePhotoId?: string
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
        extension,
        canOverwrite,
        overwritePhotoId,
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
      isUploading && 'cursor-not-allowed',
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
          disabled={isPending}
          onStart={() => {
            setUploadState?.({
              isUploading: true,
              uploadError: '',
            });
          }}
          onBlobReady={async ({
            blob,
            extension, 
            hasMultipleUploads,
            isLastBlob,
            mediaType,
            originalFileName,
          }) => {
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
              if (mediaType === 'video') {
                try {
                  const conflictResponse = await checkUploadConflictAction({
                    originalFileName: resolvedOriginalFileName,
                    mediaType,
                    extension: resolvedExtension,
                  });
                  if (conflictResponse?.exists) {
                    if (shouldOverwriteAllRef.current && conflictResponse?.existingPhotoId) {
                      overwriteMetadataForThisUpload = {
                        overwritePhotoId: conflictResponse.existingPhotoId,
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
                        extension: resolvedExtension,
                        canOverwrite: Boolean(conflictResponse?.existingPhotoId),
                        overwritePhotoId: conflictResponse?.existingPhotoId,
                        overwriteTargetUrls: conflictResponse?.existingUrl
                          ? {
                            url: conflictResponse.existingUrl,
                            posterUrl: conflictResponse.existingPosterUrl,
                            previewUrl: conflictResponse.existingPreviewUrl,
                          }
                          : undefined,
                      });
                      if (decision.action === 'cancel') {
                        setUploadState?.({ isUploading: false, uploadError: '' });
                        resetUploadState?.();
                        return;
                      }
                      if (decision.action === 'skip') {
                        return; // skip this file, continue loop
                      }
                      if (decision.action === 'overwriteAll') {
                        if (conflictResponse?.existingPhotoId) {
                          shouldOverwriteAllRef.current = true;
                          overwriteMetadataForThisUpload = {
                            overwritePhotoId: conflictResponse.existingPhotoId,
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
                        if (decision.overwritePhotoId) {
                          overwriteMetadataForThisUpload = {
                            overwritePhotoId: decision.overwritePhotoId,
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
                },
              )
                .then(async ({ url }) => {
                  if (overwriteMetadataForThisUpload?.overwritePhotoId) {
                    setUploadState?.({
                      uploadMetadataByUrl: {
                        ...uploadMetadataByUrl,
                        [url]: overwriteMetadataForThisUpload,
                      },
                    });
                  }
                  if (isLastBlob) {
                    await onLastUpload?.();
                    shouldResetUploadStateAfterPending.current = true;
                    if (pathname === PATH_ADMIN_UPLOADS) {
                      setUploadState?.({ isUploading: false });
                      router.refresh();
                    } else {
                      startTransition(() => hasMultipleUploads
                        ? router.push(PATH_ADMIN_UPLOADS)
                        : router.push(pathForAdminUploadUrl(
                          url,
                          undefined,
                          resolvedOriginalFileName,
                        )));
                    }
                  }
                })
                .catch(error => {
                  console.error(error);
                  setUploadState?.({
                    isUploading: false,
                    uploadError: error.message,
                  });
                });
            }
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
                Video already exists
              </h2>
              <p className="text-sm text-dim">
                {isConflictRenameMode
                  ? 'Update the file name below or go back to choose another option.'
                  : `A video named "${conflictModalState.fileName}" is already in storage. Choose how you want to continue.`}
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
                          mediaType: 'video',
                          extension: finalExtension,
                        });
                        if (renamedConflict?.exists) {
                          setConflictRenameError('A video with this name already exists. Choose another name.');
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
                      overwritePhotoId: conflictModalState.overwritePhotoId,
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

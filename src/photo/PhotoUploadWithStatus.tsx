'use client';

import { usePathname, useRouter } from 'next/navigation';
import { PATH_ADMIN_UPLOADS, pathForAdminUploadUrl } from '@/app/path';
import MediaInput from '../components/MediaInput';
import { clsx } from 'clsx/lite';
import { useAppState } from '@/app/AppState';
import { RefObject, useTransition, useRef, useEffect } from 'react';
import Spinner from '@/components/Spinner';
import ResponsiveText from '@/components/primitives/ResponsiveText';
import { useAppText } from '@/i18n/state/client';
import { uploadMediaFromClient } from './storage';
import { checkUploadConflictAction } from '@/photo/actions';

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

  return (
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
              if (mediaType === 'video') {
                try {
                  const conflict = await checkUploadConflictAction({
                    originalFileName: resolvedOriginalFileName,
                    mediaType,
                    extension: resolvedExtension,
                  });
                  if (conflict?.exists) {
                    const decisionRaw = window.prompt(
                      [
                        `A video named "${resolvedOriginalFileName}" already exists.`,
                        'Type "overwrite" to replace it, "rename" to upload with a new name, or "cancel" to stop.',
                      ].join('\n'),
                      'overwrite',
                    );
                    const decision = decisionRaw?.trim().toLowerCase();
                    if (!decision || decision === 'cancel') {
                      setUploadState?.({
                        isUploading: false,
                        uploadError: '',
                      });
                      return;
                    }
                    if (decision !== 'overwrite' && decision !== 'rename') {
                      setUploadState?.({
                        isUploading: false,
                        uploadError: '',
                      });
                      return;
                    }
                    if (decision === 'rename') {
                      const renamed = window.prompt(
                        'Enter a new file name (including extension):',
                        resolvedOriginalFileName,
                      );
                      const trimmedRenamed = renamed?.trim();
                      if (!trimmedRenamed) {
                        setUploadState?.({
                          isUploading: false,
                          uploadError: '',
                        });
                        return;
                      }
                      resolvedOriginalFileName = trimmedRenamed;
                      const newExtension =
                        trimmedRenamed.includes('.')
                          ? trimmedRenamed.split('.').pop()?.toLowerCase()
                          : undefined;
                      if (newExtension) {
                        resolvedExtension = newExtension;
                      } else if (resolvedExtension) {
                        resolvedOriginalFileName =
                          `${trimmedRenamed}.${resolvedExtension}`;
                      }
                      const renamedConflict = await checkUploadConflictAction({
                        originalFileName: resolvedOriginalFileName,
                        mediaType,
                        extension: resolvedExtension,
                      });
                      if (renamedConflict?.exists) {
                        window.alert(
                          `A video named "${resolvedOriginalFileName}" already exists. Upload cancelled.`,
                        );
                        setUploadState?.({
                          isUploading: false,
                          uploadError: '',
                        });
                        return;
                      }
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
  );
};

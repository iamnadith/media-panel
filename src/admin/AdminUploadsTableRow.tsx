import ImageMedium from '@/components/image/ImageMedium';
import ImageSmall from '@/components/image/ImageSmall';
import { UrlAddStatus } from './AdminUploadsClient';
import clsx from 'clsx/lite';
import ResponsiveDate from '@/components/ResponsiveDate';
import Spinner from '@/components/Spinner';
import { FaRegCircleCheck } from 'react-icons/fa6';
import { IoCloseSharp } from 'react-icons/io5';
import { pathForAdminUploadUrl } from '@/app/path';
import DeleteUploadButton from './DeleteUploadButton';
import { Dispatch, SetStateAction, useEffect, useRef } from 'react';
import { isElementEntirelyInViewport } from '@/utility/dom';
import FieldsetWithStatus from '@/components/FieldsetWithStatus';
import EditButton from './EditButton';
import AddUploadButton from './AddUploadButton';
import { getFileNamePartsFromStorageUrl } from '@/platforms/storage';
import { useAppState } from '@/app/AppState';
import { abortClientUpload } from './upload/cancel';

function UploadProgressCircle({ progress = 0 }: { progress?: number }) {
  const progressPercent = Math.max(0, Math.min(100, Math.round(progress * 100)));
  return (
    <span
      className={clsx(
        'relative inline-flex size-5 shrink-0 items-center justify-center',
        'rounded-full text-[9px] tabular-nums text-dim',
      )}
      style={{
        background: `conic-gradient(currentColor ${progressPercent}%, transparent 0)`,
      }}
      aria-label={`Upload ${progressPercent}%`}
    >
      <span className="absolute inset-[2px] rounded-full bg-main" />
      <span className="relative">{progressPercent}</span>
    </span>
  );
}

export default function AdminUploadsTableRow({
  url,
  clientUploadId,
  status,
  statusMessage,
  progress,
  draftTitle = '',
  uploadedAt,
  size,
  tabIndex,
  shouldRedirectAfterAction,
  hideManualActions,
  isClientUpload: isClientUploadProp,
  setIsDeleting,
  setUrlAddStatuses,
}: UrlAddStatus & {
  tabIndex: number
  shouldRedirectAfterAction: boolean
  isAdding?: boolean
  isDeleting?: boolean
  isComplete?: boolean
  hideManualActions?: boolean
  setIsDeleting?: Dispatch<SetStateAction<boolean>>
  setUrlAddStatuses?: Dispatch<SetStateAction<UrlAddStatus[]>>
}) {
  const ref = useRef<HTMLDivElement>(null);
  const {
    uploadState: { clientUploads, uploadMetadataByUrl },
    setUploadState,
  } = useAppState();

  const {
    fileExtension,
    fileId,
    fileName,
  } = getFileNamePartsFromStorageUrl(url);

  const derivedOriginalFileName = fileName || undefined;

  const extension = fileExtension?.toUpperCase();

  useEffect(() => {
    if (
      status === 'adding' &&
      !isElementEntirelyInViewport(ref.current)
    ) {
      window.scrollTo({
        top: (ref.current?.offsetTop ?? 0) - 16,
        behavior: 'smooth',
      });
    }
  }, [status]);

  const isError = status === 'error';
  const isRowLoading =
    Boolean(status) && !isError;

  const updateStatus = (updatedStatus: Partial<UrlAddStatus>) => {
    setUrlAddStatuses?.(statuses => statuses.map(status => status.url === url
      ? {
        ...status,
        ...updatedStatus,
      }
      : status));
  };

  const removeRow = () => {
    setUrlAddStatuses?.(statuses => statuses
      .filter(({ url: urlToRemove }) => urlToRemove !== url));
    if (uploadMetadataByUrl && setUploadState) {
      const { [url]: _removed, ...remaining } = uploadMetadataByUrl;
      setUploadState({ uploadMetadataByUrl: remaining });
    }
  };

  const cancelClientUpload = () => {
    abortClientUpload(clientUploadId);
    const upload = clientUploads.find(item =>
      item.id === clientUploadId || item.previewUrl === url);
    if (upload?.previewUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(upload.previewUrl);
    }
    const remainingClientUploads = clientUploads.filter(upload =>
      upload.id !== clientUploadId && upload.previewUrl !== url);
    setUploadState?.({
      clientUploads: remainingClientUploads,
      isUploading: remainingClientUploads.some(upload =>
        upload.status === 'queued' || upload.status === 'uploading'),
    });
  };

  const uploadMetadata = uploadMetadataByUrl?.[url];
  const isAutoAddRow = hideManualActions;
  const isClientUpload = Boolean(isClientUploadProp);
  const isProcessing = status === 'adding' || status === 'waiting';
  const clientUploadStatusText = status === 'uploading'
    ? 'Uploading'
    : statusMessage ?? 'Uploading';
  const rowStatusText = status === 'added'
    ? 'Added'
    : isClientUpload
      ? clientUploadStatusText
      : status === 'adding'
        ? statusMessage ?? 'Processing'
        : 'Processing';
  const shouldShowStatusSpinner =
    rowStatusText === 'Processing' && status !== 'added';
  const shouldShowUploadProgress =
    isClientUpload && status === 'uploading';
  const hasClientPreview = isClientUpload && url.startsWith('blob:');
  const PreviewImage = isAutoAddRow ? ImageSmall : ImageMedium;

  return (
    <div
      ref={ref}
      className={clsx(
        'flex items-center grow min-w-0',
        'transition-opacity',
        isAutoAddRow
          ? 'rounded-[3px]'
          : 'rounded-lg overflow-hidden border-medium bg-extra-dim',
      )}
    >
      <div className={clsx(
        isAutoAddRow ? 'shrink-0' : 'self-stretch w-[40%] sm:w-auto shrink-0',
        'transition-transform',
      )}>
        {isClientUpload
          ? hasClientPreview
          ? <img
            title={fileId}
            src={url}
            alt={url}
            width={50}
            height={28}
            className={clsx(
              'bg-dim object-cover',
              'w-[50px] h-[28px]',
              'rounded-[3px] overflow-hidden border-main',
            )}
          />
          : <div
            className={clsx(
              'flex w-[50px] h-[28px] items-center justify-center',
              'rounded-[3px] overflow-hidden border-main bg-dim',
              'text-[9px] uppercase text-dim',
            )}
          >
            {extension || 'File'}
          </div>
          : <PreviewImage
            title={fileId}
            src={url}
            alt={url}
            aspectRatio={16 / 9}
            className={clsx(
              'bg-dim',
              isAutoAddRow
                ? clsx(
                  'w-[50px] h-[28px]',
                  'rounded-[3px] overflow-hidden border-main',
                )
                : clsx(
                  'max-sm:m-2 max-sm:mr-0',
                  'max-sm:outline-medium max-sm:shadow-sm',
                  'max-sm:rounded-sm overflow-hidden',
                ),
            )}
          />}
      </div>
      <div className={clsx(
        'flex w-full min-w-0',
        isAutoAddRow
          ? 'items-center gap-2 sm:gap-3 pl-2 sm:pl-3'
          : 'self-stretch gap-2 sm:gap-3 p-2 sm:p-3',
      )}>
        <div className={clsx(
          'w-full min-w-0',
          isAutoAddRow
            ? 'grid grid-cols-[1fr_auto] items-center gap-2'
            : 'flex flex-col gap-6',
        )}>
          <div className={clsx(
            'min-w-0',
            isAutoAddRow ? 'flex flex-col gap-0.5' : 'flex flex-col grow gap-2',
          )}>
            {isAutoAddRow
              ? <div className="truncate">
                {draftTitle || fileName}
              </div>
              : <FieldsetWithStatus
                id={`title-${url}`}
                label="Title"
                value={draftTitle}
                onChange={titleUpdated =>
                  updateStatus({ draftTitle: titleUpdated })}
                placeholder="Title (optional)"
                tabIndex={tabIndex}
                readOnly={isRowLoading}
                capitalize
                hideLabel
              />}
            {!isClientUpload && <div className="flex items-center gap-2">
              {isRowLoading || hideManualActions || isProcessing
                ? <>
                  {status === 'added'
                    ? <FaRegCircleCheck size={18} />
                    : undefined}
                </>
                : <>
                  <AddUploadButton
                    url={url}
                    title={draftTitle}
                    originalFileName={derivedOriginalFileName}
                    overwriteMediaId={uploadMetadata?.overwriteMediaId}
                    overwriteTargetUrls={uploadMetadata?.overwriteTargetUrls}
                    preferredFileNameBase={uploadMetadata?.preferredFileNameBase}
                    onAddStart={() => updateStatus({
                      status: 'adding',
                      statusMessage: 'Processing',
                    })}
                    onAddFinish={didSucceed => {
                      if (didSucceed) {
                        removeRow();
                      } else {
                        updateStatus({
                          status: undefined,
                          statusMessage: 'Add failed. Fix issues and retry.',
                        });
                      }
                    }}
                    shouldRedirectToAdminMedia={shouldRedirectAfterAction}
                    disabled={isRowLoading}
                    tooltipSide="bottom"
                  />
                  <EditButton
                    path={pathForAdminUploadUrl(
                      url,
                      draftTitle,
                      derivedOriginalFileName,
                    )}
                    disabled={isRowLoading}
                    tooltip="Review EXIF details before adding"
                    hideText="always"
                    tooltipSide="bottom"
                  />
                  <DeleteUploadButton
                    urls={[url]}
                    shouldRedirectToAdminMedia={shouldRedirectAfterAction}
                    onDeleteStart={() => setIsDeleting?.(true)}
                    onDelete={() => {
                      setIsDeleting?.(false);
                      removeRow();
                    }}
                    disabled={isRowLoading}
                    tooltip="Delete upload"
                    tooltipSide="bottom"
                  />
                </>}
            </div>}
          </div>
          <div className={clsx(
            'flex gap-2 sm:gap-3 min-w-0',
            isAutoAddRow ? 'text-sm text-dim justify-end' : 'ml-0.5',
          )}>
            {isRowLoading || isProcessing || isClientUpload
              ? <span
                className="inline-flex min-w-0 items-center"
                aria-live={isClientUpload ? 'polite' : undefined}
              >
                <span className="truncate">
                  {rowStatusText}
                </span>
                {shouldShowStatusSpinner &&
                  <Spinner
                    size={13}
                    className="ml-1.5 translate-y-[0.5px]"
                  />}
                {shouldShowUploadProgress &&
                  <span className="ml-1.5">
                    <UploadProgressCircle progress={progress} />
                  </span>}
                {isClientUpload &&
                  <button
                    type="button"
                    className={clsx(
                      'ml-2 inline-flex h-6 shrink-0 items-center gap-1',
                      'rounded-full border px-2 text-xs',
                      'border-gray-300 dark:border-gray-700',
                      'text-dim hover:text-main',
                    )}
                    onClick={cancelClientUpload}
                    aria-label="Cancel upload"
                    title="Cancel upload"
                  >
                    <IoCloseSharp
                      size={14}
                      className="shrink-0 translate-y-[0.5px]"
                    />
                    <span>Cancel</span>
                  </button>}
              </span>
              : hideManualActions
                ? <span className="truncate">
                  {statusMessage ?? 'Detected'}
                </span>
              : <>
                {uploadedAt
                  ? <ResponsiveDate
                    date={uploadedAt}
                    titleLabel="UPLOADED AT"
                  />
                  : '—'}
                <div className="max-sm:hidden text-dim truncate">
                  {size
                    ? `${size} ${extension}`
                  : extension}
                </div>
              </>}
          </div>
        </div>
      </div>
    </div>
  );
}

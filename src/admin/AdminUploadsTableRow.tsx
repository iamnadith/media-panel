import ImageMedium from '@/components/image/ImageMedium';
import ImageSmall from '@/components/image/ImageSmall';
import { UrlAddStatus } from './AdminUploadsClient';
import clsx from 'clsx/lite';
import ResponsiveDate from '@/components/ResponsiveDate';
import Spinner from '@/components/Spinner';
import { FaRegCircleCheck } from 'react-icons/fa6';
import { pathForAdminUploadUrl } from '@/app/path';
import DeleteUploadButton from './DeleteUploadButton';
import { Dispatch, SetStateAction, useEffect, useRef } from 'react';
import { isElementEntirelyInViewport } from '@/utility/dom';
import FieldsetWithStatus from '@/components/FieldsetWithStatus';
import EditButton from './EditButton';
import AddUploadButton from './AddUploadButton';
import { getFileNamePartsFromStorageUrl } from '@/platforms/storage';
import { useAppState } from '@/app/AppState';

export default function AdminUploadsTableRow({
  url,
  status,
  statusMessage,
  draftTitle = '',
  uploadedAt,
  size,
  tabIndex,
  shouldRedirectAfterAction,
  isAdding,
  isDeleting,
  isComplete,
  hideManualActions,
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
    uploadState: { uploadMetadataByUrl },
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
    isAdding || isDeleting || isComplete || (Boolean(status) && !isError);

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

  const uploadMetadata = uploadMetadataByUrl?.[url];
  const isAutoAddRow = hideManualActions;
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
        isAdding && !isComplete && status !== 'adding' && 'opacity-30',
      )}
    >
      <div className={clsx(
        isAutoAddRow ? 'shrink-0' : 'self-stretch w-[40%] sm:w-auto shrink-0',
        'transition-transform',
      )}>
        <PreviewImage
          title={fileId}
          src={url}
          alt={url}
          aspectRatio={3.0 / 2.0}
          className={clsx(
            'bg-dim',
            isAutoAddRow
              ? 'rounded-[3px] overflow-hidden border-main'
              : clsx(
                'max-sm:m-2 max-sm:mr-0',
                'max-sm:outline-medium max-sm:shadow-sm',
                'max-sm:rounded-sm overflow-hidden',
              ),
          )}
        />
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
            <div className="flex items-center gap-2">
              {isAdding || isComplete || hideManualActions
                ? <>
                  {status === 'added'
                    ? <FaRegCircleCheck size={18} />
                    : status === 'adding' &&
                      <Spinner
                        size={19}
                        className="translate-y-[2px]"
                      />}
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
                      statusMessage: 'Adding ...',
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
            </div>
          </div>
          <div className={clsx(
            'flex gap-2 sm:gap-3 min-w-0',
            isAutoAddRow ? 'text-sm text-dim justify-end' : 'ml-0.5',
          )}>
            {isAdding || isComplete
              ? <span className="truncate">
                {status === 'added'
                  ? 'Added'
                  : status === 'adding'
                    ? statusMessage ?? 'Adding ...'
                    : 'Waiting'}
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

import AdminTable from './AdminTable';
import { clsx } from 'clsx/lite';
import ResponsiveDate from '@/components/ResponsiveDate';
import { Media, getDisplayTranscodeStatus, titleForMedia } from '@/media';
import MediaSmall from '@/media/MediaSmall';
import Link from 'next/link';
import { pathForMedia } from '@/app/path';
import MediaDate from '@/media/MediaDate';
import AdminProcessingSyncButton from './AdminProcessingSyncButton';
import AdminRegistrationRetryButton from './AdminRegistrationRetryButton';
import AdminRegistrationDeleteButton from './AdminRegistrationDeleteButton';
import { LuFileImage, LuFileVideo2, LuPlay } from 'react-icons/lu';
export type RegistrationItem = {
  url: string
  sourceUrl?: string
  fileName: string
  originalFileName?: string
  extension?: string
  uploadedAt?: Date
  status: 'detected' | 'registering' | 'error' | 'failed'
  statusMessage: string
  errorMessage?: string
  title?: string
};

const statusBadgeClassName = (status: string) =>
  status === 'error' || status === 'failed'
    ? clsx(
      'bg-red-100 text-red-700',
      'dark:bg-red-950/50 dark:text-red-300',
    )
    : clsx(
      'bg-blue-100 text-blue-700',
      'dark:bg-blue-950/50 dark:text-blue-300',
    );

function RegistrationThumb({
  title,
  extension,
}: {
  title: string
  extension?: string
}) {
  const isVideoUpload = ['mp4', 'mov', 'webm', 'mkv']
    .includes((extension || '').toLowerCase());
  const isImageUpload = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic', 'heif']
    .includes((extension || '').toLowerCase());

  return (
    <div
      className={clsx(
        'relative min-w-[50px] rounded-[3px] overflow-hidden border-main',
        'w-[50px] bg-black',
      )}
      style={{ aspectRatio: 16 / 9 }}
      title={title}
    >
      {isVideoUpload
        ? <div
          className={clsx(
            'absolute inset-0 flex items-center justify-center',
            'bg-black text-white',
          )}
        >
          <LuPlay size={16} className="drop-shadow" />
        </div>
        : <div
          className={clsx(
            'absolute inset-0 flex items-center justify-center',
            'bg-neutral-100 text-neutral-500',
            'dark:bg-neutral-900 dark:text-neutral-400',
          )}
        >
          {isImageUpload
            ? <LuFileImage size={16} />
            : <LuFileVideo2 size={16} />}
        </div>}
    </div>
  );
}

function RegisteringTable({
  items,
}: {
  items: RegistrationItem[]
}) {
  if (items.length === 0) {
    return <div className="text-sm text-dim">No files registering.</div>;
  }

  return (
    <AdminTable>
      {items.map(item => {
        const isErroredRegistration =
          item.status === 'error' || item.status === 'failed';
        const title = (
          item.title ||
          item.originalFileName ||
          item.fileName
        ).toLocaleUpperCase();
        return (
          <>
            <RegistrationThumb
              key={`${item.url}-thumb`}
              title={title}
              extension={item.extension}
            />
            <div
              key={`${item.url}-main`}
              className={clsx(
                'flex min-w-0 flex-col gap-0.5 lg:flex-row lg:items-start',
                'lg:gap-x-2',
              )}
            >
              <div className="min-w-0 flex flex-1 flex-col items-start gap-0.5">
                <div className="flex min-w-0 items-center gap-1.5 self-stretch">
                  <span className="block min-w-0 flex-1 truncate">
                    {title}
                  </span>
                  <span
                    className={clsx(
                      'shrink-0 rounded-sm px-[5px] py-[3px]',
                      'text-xs leading-none uppercase',
                      statusBadgeClassName(item.status),
                    )}
                  >
                    {item.status}
                  </span>
                </div>
                {item.status !== 'registering' &&
                  <span
                    className={clsx(
                      'block max-w-full truncate text-xs',
                      isErroredRegistration
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-dim',
                    )}
                  >
                    {item.statusMessage}
                  </span>}
              </div>
              <div
                className={clsx(
                  'flex min-w-0 gap-1.5 w-full',
                  'lg:w-auto lg:max-w-[30%] lg:shrink-0 uppercase text-dim',
                )}
              >
                {item.uploadedAt
                  ? <ResponsiveDate date={item.uploadedAt} className="truncate" />
                  : null}
              </div>
            </div>
            <div
              key={`${item.url}-actions`}
              className="flex shrink-0 flex-nowrap gap-2 items-center"
            >
              {isErroredRegistration &&
                <>
                  <AdminRegistrationRetryButton
                    url={item.url}
                    sourceUrl={item.sourceUrl}
                    originalFileName={item.originalFileName}
                    title={item.title}
                  />
                  <AdminRegistrationDeleteButton
                    url={item.url}
                    sourceUrl={item.sourceUrl}
                  />
                </>}
            </div>
          </>
        );
      })}
    </AdminTable>
  );
}

function ProcessingTable({
  items,
}: {
  items: Media[]
}) {
  if (items.length === 0) {
    return <div className="text-sm text-dim">No files processing.</div>;
  }

  return (
    <AdminTable>
      {items.map(photo => {
        const statusLabel = getDisplayTranscodeStatus(photo);
        return (
          <>
            <MediaSmall
              key={`${photo.id}-thumb`}
              photo={photo}
              thumbnailAspectRatio={16 / 9}
              enableVideoPreview={false}
              allowPlaybackFallback={false}
            />
            <div
              key={`${photo.id}-main`}
              className={clsx(
                'flex min-w-0 flex-col gap-0.5 lg:flex-row lg:items-start',
                'lg:gap-x-2',
              )}
            >
              <div className="min-w-0 flex flex-1 flex-col items-start gap-0.5">
                <div className="flex min-w-0 items-center gap-1.5 self-stretch">
                  <span className="min-w-0 flex-1">
                    <Link
                      href={pathForMedia({ photo })}
                      prefetch={false}
                      className="block truncate"
                    >
                      {titleForMedia(photo, false)?.toLocaleUpperCase()}
                    </Link>
                  </span>
                  {statusLabel &&
                    <span
                      className={clsx(
                        'shrink-0 rounded-sm px-[5px] py-[3px]',
                        'text-xs leading-none uppercase',
                        statusBadgeClassName(statusLabel),
                      )}
                    >
                      {statusLabel}
                    </span>}
                </div>
              </div>
              <div
                className={clsx(
                  'flex min-w-0 gap-1.5 w-full',
                  'lg:w-auto lg:max-w-[30%] lg:shrink-0 uppercase text-dim',
                )}
              >
                <MediaDate
                  photo={photo}
                  dateType="createdAt"
                  className="truncate"
                  timezone={undefined}
                />
              </div>
            </div>
            <div
              key={`${photo.id}-actions`}
              className="flex shrink-0 flex-nowrap gap-2 items-center"
            >
              <AdminProcessingSyncButton photo={photo} />
            </div>
          </>
        );
      })}
    </AdminTable>
  );
}

export default function AdminProcessingTable({
  registering,
  processing,
}: {
  registering: RegistrationItem[]
  processing: Media[]
}) {
  const hasRegisteringItems = registering.length > 0;

  return (
    <div className="space-y-4">
      {hasRegisteringItems && <>
        <div className="px-0.5 text-[10px] uppercase tracking-wide text-dim">
          Registering
        </div>
        <RegisteringTable items={registering} />
        <div className="h-px w-full bg-medium" />
      </>}

      <div className="px-0.5 text-[10px] uppercase tracking-wide text-dim">
        Processing
      </div>
      <ProcessingTable items={processing} />
    </div>
  );
}

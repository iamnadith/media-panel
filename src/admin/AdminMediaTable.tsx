'use client';

import { Media, getDisplayTranscodeStatus, titleForMedia } from '@/media';
import AdminTable from './AdminTable';
import { Fragment } from 'react';
import MediaSmall from '@/media/MediaSmall';
import { clsx } from 'clsx/lite';
import { pathForAdminMediaEdit, pathForMedia } from '@/app/path';
import Link from 'next/link';
import MediaDate from '@/media/MediaDate';
import EditButton from './EditButton';
import { useAppState } from '@/app/AppState';
import { RevalidateMedia } from '@/media/InfiniteMediaScroll';
import MediaSyncButton from './MediaSyncButton';
import DeleteMediaButton from './DeleteMediaButton';
import { Timezone } from '@/utility/timezone';
import { photoNeedsToBeUpdated } from '@/media/update';
import MediaVisibilityIcon from '@/media/visibility/MediaVisibilityIcon';
import { doesMediaHaveDefaultVisibility } from '@/media/visibility';
import UpdateTooltip from '@/media/update/UpdateTooltip';
import MediaColors from '@/media/color/MediaColors';
import SyncColorButton from '@/media/color/SyncColorButton';

const getMediaStatusLabel = (photo: Media) =>
  getDisplayTranscodeStatus(photo);

const getVideoLibrarySummary = (photo: Media) => {
  if (photo.mediaType !== 'video') { return undefined; }

  const values = [
    photo.contentType?.replaceAll('-', ' '),
    photo.studio,
    photo.performers.slice(0, 2).join(', ') || undefined,
    photo.rating ? `${photo.rating}/5` : undefined,
    photo.watched ? 'watched' : undefined,
  ].filter(Boolean);

  return values.length > 0 ? values.join(' / ') : undefined;
};

export default function AdminMediaTable({
  photos,
  onLastMediaVisible,
  revalidateMedia,
  photoIdsSyncing = [],
  hasAiTextGeneration,
  dateType = 'createdAt',
  canEdit = true,
  canDelete = true,
  timezone,
  shouldScrollIntoViewOnExternalSync,
  updateMode,
  debugColorData,
  showStatusLabel = true,
}: {
  photos: Media[],
  onLastMediaVisible?: () => void
  revalidateMedia?: RevalidateMedia
  photoIdsSyncing?: string[]
  hasAiTextGeneration: boolean
  dateType?: 'createdAt' | 'updatedAt'
  canEdit?: boolean
  canDelete?: boolean
  timezone?: Timezone
  shouldScrollIntoViewOnExternalSync?: boolean
  // Only sync color data where possible
  updateMode?: boolean
  debugColorData?: boolean
  showStatusLabel?: boolean
}) {
  const { invalidateSwr } = useAppState();

  const opacityForMediaId = (photoId: string) =>
    photoIdsSyncing.length > 0 && !photoIdsSyncing.includes(photoId)
      ? 'opacity-40'
      : undefined;

  return (
    <AdminTable>
      {photos.map((photo, index) => {
        const statusLabel = getMediaStatusLabel(photo);
        const videoLibrarySummary = getVideoLibrarySummary(photo);
        return <Fragment key={photo.id}>
          <MediaSmall
            photo={photo}
            onVisible={index === photos.length - 1
              ? onLastMediaVisible
              : undefined}
            className={opacityForMediaId(photo.id)}
            thumbnailAspectRatio={16 / 9}
          />
          <div className={clsx(
            'flex flex-col lg:flex-row min-w-0 gap-x-3',
            opacityForMediaId(photo.id),
          )}>
            <span
              key={photo.id}
              className="lg:w-[70%] min-w-0 flex flex-col items-start gap-1"
            >
              <span className="min-w-0 flex items-center gap-1.5">
                <span className={clsx(
                  'truncate',
                  photo.hidden && 'text-dim',
                )}>
                  <Link
                    href={pathForMedia({ photo })}
                    prefetch={false}
                  >
                    {titleForMedia(photo, false)?.toLocaleUpperCase()}
                  </Link>
                  {debugColorData && photo.colorData &&
                    <div>
                      <MediaColors colorData={photo.colorData} />
                    </div>}
                </span>
                {!doesMediaHaveDefaultVisibility(photo) &&
                  <span className={clsx(
                    'inline-flex items-center',
                    photo.hidden && 'text-dim',
                  )}>
                    <MediaVisibilityIcon photo={photo} />
                  </span>}
                {photoNeedsToBeUpdated(photo) &&
                  <span>
                    <UpdateTooltip photo={photo} />
                  </span>}
                {photo.priorityOrder !== null &&
                  <span className={clsx(
                    'px-[5px] py-[3px] sm:ml-[3px]',
                    'text-xs leading-none',
                    'bg-medium text-main rounded-sm',
                  )}>
                    {photo.priorityOrder}
                  </span>}
                {showStatusLabel && statusLabel &&
                  <span className={clsx(
                    'px-[5px] py-[3px] sm:ml-[3px]',
                    'text-xs leading-none uppercase',
                    statusLabel === 'failed'
                      ? clsx(
                        'bg-red-100 text-red-700',
                        'dark:bg-red-950/50 dark:text-red-300',
                      )
                      : clsx(
                        'bg-blue-100 text-blue-700',
                        'dark:bg-blue-950/50 dark:text-blue-300',
                      ),
                    'rounded-sm',
                  )}>
                    {statusLabel}
                  </span>}
              </span>
              {videoLibrarySummary &&
                <span className={clsx(
                  'text-xs uppercase tracking-wide text-dim',
                  'whitespace-normal break-words',
                )}>
                  {videoLibrarySummary}
                </span>}
            </span>
            <div className={clsx(
              'flex min-w-0 gap-1.5 w-full',
              'lg:w-[30%] uppercase',
              'text-dim',
            )}>
              <MediaDate
                {...{ photo, dateType, timezone }}
                className="truncate"
              />
            </div>
          </div>
          <div className={clsx(
            'flex flex-nowrap',
            'gap-2 items-center',
          )}>
            {canEdit &&
              <EditButton path={pathForAdminMediaEdit(photo)} />}
            <MediaSyncButton
              photo={photo}
              onSyncComplete={invalidateSwr}
              isSyncingExternal={photoIdsSyncing.includes(photo.id)}
              hasAiTextGeneration={hasAiTextGeneration}
              disabled={photoIdsSyncing.length > 0}
              className={opacityForMediaId(photo.id)}
              shouldConfirm
              shouldToast
              shouldScrollIntoViewOnExternalSync={
                shouldScrollIntoViewOnExternalSync}
              updateMode={updateMode}
            />
            {debugColorData &&
              <SyncColorButton photoId={photo.id} />}
            {canDelete &&
              <DeleteMediaButton
                photo={photo}
                onDelete={() => revalidateMedia?.(photo.id, true)}
              />}
          </div>
        </Fragment>;
      })}
    </AdminTable>
  );
}

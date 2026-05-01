'use client';

import { clsx } from 'clsx/lite';
import AppGrid from '@/components/AppGrid';
import AdminMediaTable from '@/admin/AdminMediaTable';
import AdminMediaTableInfinite from '@/admin/AdminMediaTableInfinite';
import PathLoaderButton from '@/components/primitives/PathLoaderButton';
import { PATH_ADMIN_MEDIA_UPDATES } from '@/app/path';
import { Media } from '@/media';
import { StorageListResponse } from '@/platforms/storage';
import { Timezone } from '@/utility/timezone';
import { useAppState } from '@/app/AppState';
import MediaUploadWithStatus from '@/media/MediaUploadWithStatus';
import { pluralize } from '@/utility/string';
import IconBroom from '@/components/icons/IconBroom';
import ResponsiveText from '@/components/primitives/ResponsiveText';
import { useAppText } from '@/i18n/state/client';
import SyncColorButton from '@/media/color/SyncColorButton';
import AdminUploadsClient from './AdminUploadsClient';
import { Albums } from '@/album';
import { Tags } from '@/tag';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

const AUTO_SYNC_POLL_INTERVAL_MS = 10000;

export default function AdminMediaClient({
  photos,
  photosCount,
  photosCountNeedsSync,
  pendingUploadUrls,
  uniqueAlbums,
  uniqueTags,
  shouldResize,
  hasAiTextGeneration,
  onLastUpload,
  infiniteScrollInitial,
  infiniteScrollMultiple,
  timezone,
  debugColorData,
}: {
  photos: Media[]
  photosCount: number
  photosCountNeedsSync: number
  pendingUploadUrls: StorageListResponse
  uniqueAlbums: Albums
  uniqueTags: Tags
  shouldResize: boolean
  hasAiTextGeneration: boolean
  onLastUpload: () => Promise<void>
  infiniteScrollInitial: number
  infiniteScrollMultiple: number
  timezone: Timezone
  debugColorData?: boolean
}) {
  const { uploadState: { isUploading } } = useAppState();
  const router = useRouter();

  const appText = useAppText();

  useEffect(() => {
    if (isUploading) { return; }

    const interval = window.setInterval(() => {
      router.refresh();
    }, AUTO_SYNC_POLL_INTERVAL_MS);

    return () => window.clearInterval(interval);
  }, [isUploading, router]);

  return (
    <AppGrid
      contentMain={
        <div className="space-y-4">
          <div className="flex gap-4">
            <div className="grow min-w-0">
              <MediaUploadWithStatus
                inputId="admin-photos"
                shouldResize={shouldResize}
                onLastUpload={onLastUpload}
              />
            </div>
            {debugColorData &&
              <SyncColorButton />}
            {photosCountNeedsSync > 0 &&
              <PathLoaderButton
                path={PATH_ADMIN_MEDIA_UPDATES}
                icon={<IconBroom
                  size={18}
                  className="translate-x-[-1px]"
                />}
                tooltip={(
                  pluralize(
                    photosCountNeedsSync,
                    appText.photo.photo,
                    appText.photo.photoPlural.toLocaleLowerCase(),
                  ) +
                  ' missing data or AI-generated text'
                )}
                className={clsx(
                  'text-blue-600 dark:text-blue-400',
                  'border border-blue-200 dark:border-blue-800/60',
                  'active:bg-blue-50 dark:active:bg-blue-950/50',
                  'disabled:bg-blue-50 dark:disabled:bg-blue-950/50',
                  isUploading && 'hidden md:inline-flex',
                )}
                spinnerColor="text"
                spinnerClassName="text-blue-200 dark:text-blue-600/40"
                hideText="never"
              >
                <ResponsiveText shortText={photosCountNeedsSync}>
                  {pluralize(
                    photosCountNeedsSync,
                    appText.admin.update,
                    appText.admin.updatePlural,
                  )}
                </ResponsiveText>
              </PathLoaderButton>}
          </div>
          {pendingUploadUrls.length > 0 &&
            <div className={clsx(
              'border-b pb-6',
              'border-gray-200 dark:border-gray-700',
              'space-y-4',
            )}>
              <div className="font-bold">
                Pending Uploads ({pendingUploadUrls.length})
              </div>
              <AdminUploadsClient
                urls={pendingUploadUrls}
                uniqueAlbums={uniqueAlbums}
                uniqueTags={uniqueTags}
                autoAdd
              />
            </div>}
          {/* Use custom spacing to address gap/space-y compatibility quirks */}
          <div className="space-y-[6px] sm:space-y-[10px]">
            <AdminMediaTable
              photos={photos}
              hasAiTextGeneration={hasAiTextGeneration}
              timezone={timezone}
              debugColorData={debugColorData}
            />
            {photosCount > photos.length &&
              <AdminMediaTableInfinite
                initialOffset={infiniteScrollInitial}
                itemsPerPage={infiniteScrollMultiple}
                hasAiTextGeneration={hasAiTextGeneration}
                timezone={timezone}
                debugColorData={debugColorData}
              />}
          </div>
        </div>}
    />
  );
}

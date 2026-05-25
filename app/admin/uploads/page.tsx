import AppGrid from '@/components/AppGrid';
import { getUniqueTagsCached } from '@/media/cache';
import AdminUploadsClient from '@/admin/AdminUploadsClient';
import { getAlbumsWithMeta } from '@/album/query';
import {
  getUnregisteredStorageUploads,
} from '@/admin/processing/server';
import { getPendingMediaProcessing } from '@/media/query';
import { getDisplayTranscodeStatus } from '@/media';
import type { UrlAddStatus } from '@/admin/upload';
import clsx from 'clsx/lite';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';
export const revalidate = 0;

const registrationRowToStatus = (
  upload: Awaited<ReturnType<typeof getUnregisteredStorageUploads>>[number],
): UrlAddStatus => ({
  url: upload.url,
  fileName: upload.fileName,
  originalFileName: upload.originalFileName,
  uploadedAt: upload.uploadedAt,
  status: upload.status === 'error'
    ? 'error'
    : upload.status === 'registering'
      ? 'adding'
      : 'waiting',
  statusMessage:
    upload.status === 'error'
      ? upload.errorMessage || 'Registration failed'
      : upload.status === 'registering'
        ? 'Registering in database'
        : 'Detected by worker',
  draftTitle: upload.title,
  mediaId: upload.mediaId,
});

const processingRowToStatus = (
  upload: Awaited<ReturnType<typeof getPendingMediaProcessing>>[number],
): UrlAddStatus | undefined => {
  const transcodeStatus = getDisplayTranscodeStatus(upload);
  if (!transcodeStatus) { return undefined; }

  return {
    url: upload.posterUrl || upload.url,
    fileName: upload.url.split('/').pop() || upload.url,
    originalFileName: upload.url.split('/').pop() || upload.url,
    uploadedAt: upload.createdAt,
    status: transcodeStatus === 'failed' ? 'error' : 'waiting',
    statusMessage: transcodeStatus === 'processing'
      ? 'Processing video'
      : transcodeStatus === 'pending'
        ? 'Queued for video processing'
        : upload.transcodeError || 'Video processing failed',
    draftTitle: upload.title,
    mediaId: upload.id,
  };
};

export default async function AdminUploadsPage() {
  const [
    uniqueAlbums,
    uniqueTags,
    registrationUploads,
    videoProcessingUploads,
  ] = await Promise.all([
    getAlbumsWithMeta(),
    getUniqueTagsCached(),
    getUnregisteredStorageUploads().catch(() => []),
    getPendingMediaProcessing().catch(() => []),
  ]);

  const registeringUrls = registrationUploads.map(registrationRowToStatus);
  const processingUrls = videoProcessingUploads
    .map(processingRowToStatus)
    .filter((upload): upload is UrlAddStatus => Boolean(upload));

  return (
    <AppGrid
      contentMain={
        <div className="space-y-4">
          <div className={clsx(
            'text-[10px] uppercase tracking-wide text-dim',
            'px-0.5',
          )}>
            Registering
          </div>
          <AdminUploadsClient {...{
            urls: registeringUrls,
            uniqueAlbums,
            uniqueTags,
            hideManualActions: true,
            showPersistedUploads: true,
          }} />

          <div className="h-px w-full bg-medium" />

          <div className={clsx(
            'text-[10px] uppercase tracking-wide text-dim',
            'px-0.5',
          )}>
            Processing
          </div>
          <AdminUploadsClient {...{
            urls: processingUrls,
            uniqueAlbums,
            uniqueTags,
            hideManualActions: true,
            showPersistedUploads: true,
          }} />
        </div>
      }
    />
  );
}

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
  status:
    upload.status === 'error' ? 'error' :
      upload.status === 'registered' ? 'added' :
        upload.status === 'registering' ? 'adding' : 'waiting',
  statusMessage:
    upload.status === 'error'
      ? upload.errorMessage || 'Registration failed'
      : upload.status === 'registered'
        ? 'Registered in database'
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

  const urls = [
    ...registrationUploads.map(registrationRowToStatus),
    ...videoProcessingUploads
      .map(processingRowToStatus)
      .filter((upload): upload is UrlAddStatus => Boolean(upload)),
  ];

  return (
    <AppGrid
      contentMain={
        <AdminUploadsClient {...{
          urls,
          uniqueAlbums,
          uniqueTags,
          hideManualActions: true,
          showPersistedUploads: true,
        }} />}
    />
  );
}

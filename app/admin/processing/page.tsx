import AppGrid from '@/components/AppGrid';
import AdminProcessingTable, {
  type RegistrationItem,
} from '@/admin/AdminProcessingTable';
import {
  getActiveWorkerRegistrationUploads,
  getActiveWorkerRegistrationUploadsCached,
} from '@/admin/processing/server';
import { getPendingMediaProcessingCached } from '@/media/cache';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';
export const revalidate = 0;

const registrationRowToStatus = (
  upload: Awaited<ReturnType<typeof getActiveWorkerRegistrationUploads>>[number],
): RegistrationItem => ({
  url: upload.url,
  fileName: upload.fileName,
  originalFileName: upload.originalFileName,
  extension: upload.extension,
  uploadedAt: upload.uploadedAt,
  status: upload.status === 'registering' ? 'registering' : 'detected',
  statusMessage: upload.status === 'registering'
    ? 'Registering in database'
    : 'Detected by worker',
  title: upload.title,
});

export default async function AdminProcessingPage() {
  const [
    registrationUploads,
    videoProcessingUploads,
  ] = await Promise.all([
    getActiveWorkerRegistrationUploadsCached().catch(() => []),
    getPendingMediaProcessingCached().catch(() => []),
  ]);

  const registeringUrls = registrationUploads.map(registrationRowToStatus);

  return (
    <AppGrid
      contentMain={
        <AdminProcessingTable
          registering={registeringUrls}
          processing={videoProcessingUploads}
        />
      }
    />
  );
}

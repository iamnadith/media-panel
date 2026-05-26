import AppGrid from '@/components/AppGrid';
import AdminProcessingTable, {
  type RegistrationItem,
} from '@/admin/AdminProcessingTable';
import {
  getUnregisteredStorageUploads,
  getUnregisteredStorageUploadsCached,
} from '@/admin/processing/server';
import { getPendingMediaProcessingCached } from '@/media/cache';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';
export const revalidate = 0;

const registrationRowToStatus = (
  upload: Awaited<ReturnType<typeof getUnregisteredStorageUploads>>[number],
): RegistrationItem => ({
  url: upload.url,
  sourceUrl: upload.sourceUrl,
  fileName: upload.fileName,
  originalFileName: upload.originalFileName,
  extension: upload.extension,
  uploadedAt: upload.uploadedAt,
  status: upload.status === 'error'
    ? 'error'
    : upload.status === 'registering'
      ? 'registering'
      : 'detected',
  statusMessage: upload.status === 'error'
    ? upload.errorMessage || 'Registration failed'
    : upload.status === 'registering'
      ? 'Registering in database'
      : 'Detected by worker',
  errorMessage: upload.errorMessage,
  title: upload.title,
});

export default async function AdminProcessingPage() {
  const [
    registrationUploads,
    videoProcessingUploads,
  ] = await Promise.all([
    getUnregisteredStorageUploadsCached().catch(() => []),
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

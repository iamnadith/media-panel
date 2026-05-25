import AppGrid from '@/components/AppGrid';
import AdminProcessingTable, {
  type RegistrationItem,
} from '@/admin/AdminProcessingTable';
import {
  getUnregisteredStorageUploads,
} from '@/admin/processing/server';
import { getPendingMediaProcessing } from '@/media/query';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';
export const revalidate = 0;

const registrationRowToStatus = (
  upload: Awaited<ReturnType<typeof getUnregisteredStorageUploads>>[number],
): RegistrationItem => ({
  url: upload.url,
  fileName: upload.fileName,
  originalFileName: upload.originalFileName,
  uploadedAt: upload.uploadedAt,
  status: upload.status === 'error'
    ? 'error'
    : upload.status === 'registering'
      ? 'registering'
      : 'detected',
  statusMessage:
    upload.status === 'error'
      ? upload.errorMessage || 'Registration failed'
      : upload.status === 'registering'
        ? 'Registering in database'
        : 'Detected by worker',
  title: upload.title,
});

export default async function AdminProcessingPage() {
  const [
    registrationUploads,
    videoProcessingUploads,
  ] = await Promise.all([
    getUnregisteredStorageUploads().catch(() => []),
    getPendingMediaProcessing().catch(() => []),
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

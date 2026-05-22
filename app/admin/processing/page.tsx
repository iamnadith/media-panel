import AdminProcessingClient from '@/admin/AdminProcessingClient';
import {
  getUnregisteredStorageUploads,
  getWorkerRegisteringUrls,
} from '@/admin/processing/server';
import { AI_CONTENT_GENERATION_ENABLED } from '@/app/config';
import {
  getAllMediaStorageReferences,
  getPendingMediaProcessing,
} from '@/media/query';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function AdminProcessingPage() {
  const [
    photos,
    detectedUploads,
    knownMediaReferences,
    registeringUrls,
  ] = await Promise.all([
    getPendingMediaProcessing(),
    getUnregisteredStorageUploads(),
    getAllMediaStorageReferences(),
    getWorkerRegisteringUrls(),
  ]);

  return (
    <AdminProcessingClient
      photos={photos}
      detectedUploads={detectedUploads}
      registeringUrls={registeringUrls}
      knownMediaReferences={knownMediaReferences}
      hasAiTextGeneration={AI_CONTENT_GENERATION_ENABLED}
    />
  );
}

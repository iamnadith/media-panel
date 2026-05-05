import AdminProcessingClient from '@/admin/AdminProcessingClient';
import { getUnregisteredStorageUploads } from '@/admin/processing/server';
import { AI_CONTENT_GENERATION_ENABLED } from '@/app/config';
import {
  getAllMediaStorageReferences,
  getPendingMediaProcessing,
} from '@/media/query';

export const maxDuration = 60;

export default async function AdminProcessingPage() {
  const [photos, detectedUploads, knownMediaReferences] = await Promise.all([
    getPendingMediaProcessing().catch(() => []),
    getUnregisteredStorageUploads().catch(() => []),
    getAllMediaStorageReferences().catch(() => []),
  ]);

  return (
    <AdminProcessingClient
      photos={photos}
      detectedUploads={detectedUploads}
      knownMediaReferences={knownMediaReferences}
      hasAiTextGeneration={AI_CONTENT_GENERATION_ENABLED}
    />
  );
}

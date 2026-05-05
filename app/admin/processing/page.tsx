import AdminProcessingClient from '@/admin/AdminProcessingClient';
import { AI_CONTENT_GENERATION_ENABLED } from '@/app/config';
import { getStorageUploadUrlsNoStore } from '@/platforms/storage/cache';
import { getPendingMediaProcessing } from '@/media/query';

export const maxDuration = 60;

export default async function AdminProcessingPage() {
  const [photos, detectedUploads] = await Promise.all([
    getPendingMediaProcessing().catch(() => []),
    getStorageUploadUrlsNoStore().catch(() => []),
  ]);

  return (
    <AdminProcessingClient
      photos={photos}
      detectedUploads={detectedUploads}
      hasAiTextGeneration={AI_CONTENT_GENERATION_ENABLED}
    />
  );
}

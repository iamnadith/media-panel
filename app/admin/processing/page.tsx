import AdminProcessingClient from '@/admin/AdminProcessingClient';
import { AI_CONTENT_GENERATION_ENABLED } from '@/app/config';
import { getStorageUploadUrlsNoStore } from '@/platforms/storage/cache';
import {
  countPendingVideoTranscodes,
  getPendingMediaProcessing,
} from '@/media/query';

export const maxDuration = 60;

export default async function AdminProcessingPage() {
  const [photos, remaining, detectedUploads] = await Promise.all([
    getPendingMediaProcessing().catch(() => []),
    countPendingVideoTranscodes().catch(() => 0),
    getStorageUploadUrlsNoStore().catch(() => []),
  ]);

  return (
    <AdminProcessingClient
      photos={photos}
      remainingInitial={remaining}
      detectedUploads={detectedUploads}
      hasAiTextGeneration={AI_CONTENT_GENERATION_ENABLED}
    />
  );
}

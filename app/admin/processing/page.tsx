import AdminProcessingClient from '@/admin/AdminProcessingClient';
import { AI_CONTENT_GENERATION_ENABLED } from '@/app/config';
import {
  countPendingVideoTranscodes,
  getPendingMediaProcessing,
} from '@/media/query';

export const maxDuration = 60;

export default async function AdminProcessingPage() {
  const [photos, remaining] = await Promise.all([
    getPendingMediaProcessing(50).catch(() => []),
    countPendingVideoTranscodes().catch(() => 0),
  ]);

  return (
    <AdminProcessingClient
      photos={photos}
      remainingInitial={remaining}
      hasAiTextGeneration={AI_CONTENT_GENERATION_ENABLED}
    />
  );
}

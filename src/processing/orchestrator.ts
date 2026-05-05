import {
  PROCESSING_ORCHESTRATOR_BASE_URL,
  PROCESSING_ORCHESTRATOR_SECRET,
} from '@/app/config';

export const hasProcessingOrchestrator = () =>
  Boolean(
    PROCESSING_ORCHESTRATOR_BASE_URL &&
    PROCESSING_ORCHESTRATOR_SECRET,
  );

export const triggerProcessingOrchestrator = async () => {
  if (!hasProcessingOrchestrator()) { return false; }

  const baseUrl = PROCESSING_ORCHESTRATOR_BASE_URL!.replace(/\/+$/, '');
  const response = await fetch(`${baseUrl}/run`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${PROCESSING_ORCHESTRATOR_SECRET}`,
    },
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(
      text || `Processing orchestrator failed (${response.status})`,
    );
  }

  return true;
};

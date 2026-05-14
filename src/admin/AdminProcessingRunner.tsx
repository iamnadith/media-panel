'use client';

import { useAppState } from '@/app/AppState';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef } from 'react';

type RunResponse = {
  triggered?: boolean
  remaining?: number
  error?: string
};

const callWorker = (): Promise<RunResponse> =>
  fetch('/api/processing/trigger', {
    method: 'POST',
    cache: 'no-store',
  })
    .then(res => res.json())
    .catch(() => ({ error: 'Network error' }));

const ACTIVE_DELAY_MS = 1500;
const WAITING_FOR_REGISTRATION_DELAY_MS = 500;
const IDLE_POLL_DELAY_MS = 10000;
const ERROR_RETRY_DELAY_MS = 8000;

export default function AdminProcessingRunner() {
  const router = useRouter();
  const { uploadState, processingCount, refreshAdminData } = useAppState();
  const clientUploads = uploadState.clientUploads;
  const metadataByUrl = uploadState.uploadMetadataByUrl ?? {};
  const hasActiveBrowserUploads = useMemo(
    () => clientUploads.some(upload => !upload.uploadedUrl && upload.status !== 'error'),
    [clientUploads],
  );
  const hasPendingClientWork = useMemo(() =>
    clientUploads.some(upload => upload.status !== 'error') ||
    Object.keys(metadataByUrl).length > 0 ||
    (processingCount ?? 0) > 0
  , [clientUploads, metadataByUrl, processingCount]);
  const hasActiveBrowserUploadsRef = useRef(hasActiveBrowserUploads);
  const hasPendingClientWorkRef = useRef(hasPendingClientWork);
  const timerRef = useRef<number | undefined>(undefined);
  const isWorkerRunningRef = useRef(false);

  useEffect(() => {
    hasActiveBrowserUploadsRef.current = hasActiveBrowserUploads;
  }, [hasActiveBrowserUploads]);

  useEffect(() => {
    hasPendingClientWorkRef.current = hasPendingClientWork;
  }, [hasPendingClientWork]);

  useEffect(() => {
    const clearScheduledTick = () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = undefined;
      }
    };

    const scheduleTick = (delayMs: number) => {
      if (timerRef.current || isWorkerRunningRef.current) { return; }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = undefined;
        void tick();
      }, delayMs);
    };

    const tick = async () => {
      if (isWorkerRunningRef.current) { return; }

      if (hasActiveBrowserUploadsRef.current) {
        scheduleTick(WAITING_FOR_REGISTRATION_DELAY_MS);
        return;
      }

      isWorkerRunningRef.current = true;
      try {
        const response = await callWorker();
        if (response.error) {
          scheduleTick(ERROR_RETRY_DELAY_MS);
          return;
        }

        if (response.triggered) {
          void refreshAdminData?.();
          router.refresh();
        }

        if (hasPendingClientWorkRef.current || (response.remaining ?? 0) > 0) {
          scheduleTick(ACTIVE_DELAY_MS);
          return;
        }

        scheduleTick(IDLE_POLL_DELAY_MS);
      } finally {
        isWorkerRunningRef.current = false;
      }
    };

    void tick();
    return clearScheduledTick;
  }, [refreshAdminData, router]);

  return null;
}

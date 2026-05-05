'use client';

import { useAppState } from '@/app/AppState';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef } from 'react';

type RunResponse = {
  processed?: number
  claimed?: number
  remaining?: number
  error?: string
};

const callWorker = (): Promise<RunResponse> =>
  fetch('/api/transcode/run?limit=1', { cache: 'no-store' })
    .then(res => res.json())
    .catch(() => ({ error: 'Network error' }));

const ACTIVE_DELAY_MS = 350;
const WAITING_FOR_REGISTRATION_DELAY_MS = 500;
const IDLE_POLL_DELAY_MS = 3000;
const ERROR_RETRY_DELAY_MS = 5000;

export default function AdminProcessingRunner() {
  const router = useRouter();
  const { uploadState } = useAppState();
  const clientUploads = uploadState.clientUploads;
  const hasRegisteringUploads = useMemo(
    () => clientUploads.some(upload => upload.uploadedUrl && upload.status !== 'error'),
    [clientUploads],
  );
  const hasRegisteringUploadsRef = useRef(hasRegisteringUploads);
  const timerRef = useRef<number | undefined>(undefined);
  const isWorkerRunningRef = useRef(false);

  useEffect(() => {
    hasRegisteringUploadsRef.current = hasRegisteringUploads;
  }, [hasRegisteringUploads]);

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

      if (hasRegisteringUploadsRef.current) {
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

        if ((response.claimed ?? 0) > 0 || (response.processed ?? 0) > 0) {
          router.refresh();
        }

        if ((response.remaining ?? 0) > 0 || (response.claimed ?? 0) > 0) {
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
  }, [router]);

  return null;
}

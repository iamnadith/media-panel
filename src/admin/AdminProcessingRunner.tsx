'use client';

import { useAppState } from '@/app/AppState';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef } from 'react';
import {
  isRecentWorkerQueuedClientUpload,
  shouldPruneWorkerQueuedClientUpload,
} from './upload';

type RunResponse = {
  triggered?: boolean
  error?: string
};

const callWorker = (): Promise<RunResponse> =>
  fetch('/api/processing/trigger', {
    method: 'POST',
    cache: 'no-store',
  })
    .then(res => res.json())
    .catch(() => ({ error: 'Network error' }));

const ACTIVE_REFRESH_DELAY_MS = 5000;
const WORKER_HANDOFF_DELAY_MS = 15000;
const WAITING_FOR_REGISTRATION_DELAY_MS = 500;
const IDLE_POLL_DELAY_MS = 30000;
const ERROR_RETRY_DELAY_MS = 20000;

export default function AdminProcessingRunner() {
  const router = useRouter();
  const {
    uploadState,
    processingCount,
    refreshAdminData,
    setUploadState,
  } = useAppState();
  const clientUploads = uploadState.clientUploads;
  const metadataByUrl = useMemo(
    () => uploadState.uploadMetadataByUrl ?? {},
    [uploadState.uploadMetadataByUrl],
  );
  const hasActiveBrowserUploads = useMemo(
    () => clientUploads.some(upload =>
      !upload.uploadedUrl && upload.status !== 'error'),
    [clientUploads],
  );
  const hasRecentWorkerQueuedUploads = useMemo(
    () => clientUploads.some(upload =>
      isRecentWorkerQueuedClientUpload(upload)),
    [clientUploads],
  );
  const hasPendingClientWork = useMemo(
    () => hasRecentWorkerQueuedUploads ||
      clientUploads.some(upload =>
        upload.status === 'queued' ||
        upload.status === 'uploading' ||
        upload.status === 'processing',
      ) ||
      Object.keys(metadataByUrl).length > 0 ||
      (processingCount ?? 0) > 0,
    [
      clientUploads,
      hasRecentWorkerQueuedUploads,
      metadataByUrl,
      processingCount,
    ],
  );
  const hasActiveBrowserUploadsRef = useRef(hasActiveBrowserUploads);
  const hasRecentWorkerQueuedUploadsRef =
    useRef(hasRecentWorkerQueuedUploads);
  const hasPendingClientWorkRef = useRef(hasPendingClientWork);
  const timerRef = useRef<number | undefined>(undefined);
  const isWorkerRunningRef = useRef(false);

  useEffect(() => {
    hasActiveBrowserUploadsRef.current = hasActiveBrowserUploads;
  }, [hasActiveBrowserUploads]);

  useEffect(() => {
    hasRecentWorkerQueuedUploadsRef.current = hasRecentWorkerQueuedUploads;
  }, [hasRecentWorkerQueuedUploads]);

  useEffect(() => {
    hasPendingClientWorkRef.current = hasPendingClientWork;
  }, [hasPendingClientWork]);

  useEffect(() => {
    const now = Date.now();
    const staleClientUploadIds = new Set(
      clientUploads
        .filter(upload => shouldPruneWorkerQueuedClientUpload(upload, now))
        .map(upload => upload.id),
    );
    if (staleClientUploadIds.size === 0) {
      return;
    }

    setUploadState?.(currentState => {
      const nextClientUploads = currentState.clientUploads.filter(upload =>
        !staleClientUploadIds.has(upload.id));
      if (nextClientUploads.length === currentState.clientUploads.length) {
        return {};
      }
      return {
        clientUploads: nextClientUploads,
      };
    });
  }, [clientUploads, setUploadState]);

  useEffect(() => {
    const clearScheduledTick = () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = undefined;
      }
    };

    const scheduleTick = (delayMs: number) => {
      if (timerRef.current) { return; }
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

      if (hasRecentWorkerQueuedUploadsRef.current) {
        isWorkerRunningRef.current = true;
        try {
          const response = await callWorker();
          if (response.error) {
            scheduleTick(ERROR_RETRY_DELAY_MS);
            return;
          }

          void refreshAdminData?.();
          router.refresh();
          scheduleTick(WORKER_HANDOFF_DELAY_MS);
          return;
        } finally {
          isWorkerRunningRef.current = false;
        }
      }

      if (hasPendingClientWorkRef.current) {
        if (document.visibilityState === 'visible') {
          void refreshAdminData?.();
          router.refresh();
        }
        scheduleTick(ACTIVE_REFRESH_DELAY_MS);
        return;
      }

      scheduleTick(IDLE_POLL_DELAY_MS);
    };

    void tick();
    return clearScheduledTick;
  }, [
    hasActiveBrowserUploads,
    hasPendingClientWork,
    hasRecentWorkerQueuedUploads,
    refreshAdminData,
    router,
  ]);

  return null;
}

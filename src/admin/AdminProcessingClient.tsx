'use client';

/* eslint-disable react-hooks/set-state-in-effect */

import { Media } from '@/media';
import AdminChildPage from '@/components/AdminChildPage';
import AdminMediaTable from './AdminMediaTable';
import ErrorNote from '@/components/ErrorNote';
import LoaderButton from '@/components/primitives/LoaderButton';
import Note from '@/components/Note';
import ResponsiveText from '@/components/primitives/ResponsiveText';
import { PATH_ADMIN_MEDIA } from '@/app/path';
import { useAppText } from '@/i18n/state/client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { LuListChecks } from 'react-icons/lu';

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

export default function AdminProcessingClient({
  photos,
  remainingInitial,
  hasAiTextGeneration,
}: {
  photos: Media[]
  remainingInitial: number
  hasAiTextGeneration: boolean
}) {
  const appText = useAppText();
  const router = useRouter();
  const [isRunning, setIsRunning] = useState(remainingInitial > 0);
  const [remaining, setRemaining] = useState(remainingInitial);
  const [processed, setProcessed] = useState(0);
  const [error, setError] = useState('');
  const [queuedPhotos, setQueuedPhotos] = useState(photos);
  const timerRef = useRef<number | undefined>(undefined);
  const tickRef = useRef<() => void>(() => undefined);
  const displayedPhotos = isRunning && queuedPhotos[0]
    ? queuedPhotos.map((photo, index) => index === 0
      ? { ...photo, transcodeStatus: 'processing' as const }
      : photo)
    : queuedPhotos;

  const stopTimer = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = undefined;
    }
  };

  const tick = useCallback(async () => {
    const response = await callWorker();
    if (response.error) {
      setError(response.error);
      setIsRunning(false);
      return;
    }

    setError('');
    setProcessed(count => count + (response.processed || 0));
    if (typeof response.remaining === 'number') {
      setRemaining(response.remaining);
    }
    if (response.claimed || response.processed) {
      setQueuedPhotos(current => current.slice(1));
    }
    router.refresh();

    if (response.remaining && response.remaining > 0) {
      timerRef.current = window.setTimeout(() => tickRef.current(), 350);
    } else {
      setIsRunning(false);
    }
  }, [router]);

  useEffect(() => {
    tickRef.current = tick;
  }, [tick]);

  useEffect(() => {
    setQueuedPhotos(photos);
  }, [photos]);

  useEffect(() => {
    if (!isRunning) {
      stopTimer();
      return;
    }

    tick();
    return stopTimer;
  }, [isRunning, tick]);

  return (
    <AdminChildPage
      backLabel={appText.photo.photoPlural}
      backPath={PATH_ADMIN_MEDIA}
      breadcrumb={<ResponsiveText shortText="Processing">
        Processing ({remaining})
      </ResponsiveText>}
      accessory={<div className="flex gap-2">
        <LoaderButton
          primary
          onClick={() => setIsRunning(true)}
          disabled={isRunning || remaining === 0}
        >
          Start
        </LoaderButton>
        <LoaderButton
          onClick={() => setIsRunning(false)}
          disabled={!isRunning}
        >
          Stop
        </LoaderButton>
      </div>}
    >
      <div className="space-y-6">
        {error && <ErrorNote>
          <span className="font-bold">Processing failed:</span> {error}
        </ErrorNote>}
        <Note color="blue" icon={<LuListChecks size={18} />}>
          <div className="space-y-1.5">
            <div className="font-bold">
              {isRunning
                ? 'Processing queue is running'
                : 'Processing queue is paused'}
            </div>
            <div>
              Remaining: {remaining}. Processed this session: {processed}.
            </div>
          </div>
        </Note>
        <AdminMediaTable
          photos={displayedPhotos}
          photoIdsSyncing={isRunning && displayedPhotos[0]
            ? [displayedPhotos[0].id]
            : []}
          hasAiTextGeneration={hasAiTextGeneration}
          canEdit={false}
          canDelete={false}
          dateType="createdAt"
          shouldScrollIntoViewOnExternalSync
          updateMode
        />
      </div>
    </AdminChildPage>
  );
}

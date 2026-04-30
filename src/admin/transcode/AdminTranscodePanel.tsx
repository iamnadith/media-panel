'use client';

/* eslint-disable react-hooks/set-state-in-effect, react-hooks/immutability */

import Container from '@/components/Container';
import LoaderButton from '@/components/primitives/LoaderButton';
import { useAppState } from '@/app/AppState';
import { useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx/lite';

type RunResponse = {
  processed?: number
  claimed?: number
  remaining?: number
  error?: string
};

const callWorker = (limit = 1): Promise<RunResponse> =>
  fetch(`/api/transcode/run?limit=${limit}`, { cache: 'no-store' })
    .then(res => res.json())
    .catch(() => ({ error: 'Network error' }));

export default function AdminTranscodePanel() {
  const { isUserSignedIn } = useAppState();
  const [isRunning, setIsRunning] = useState(false);
  const [processed, setProcessed] = useState(0);
  const [remaining, setRemaining] = useState<number | undefined>(undefined);
  const [error, setError] = useState('');
  const timerRef = useRef<number | null>(null);
  const tickRef = useRef<() => void>(() => undefined);

  const tick = useCallback(async () => {
    const resp = await callWorker(1);
    if (resp.error) {
      setError(resp.error);
      setIsRunning(false);
      return;
    }
    setError('');
    setProcessed(p => p + (resp.processed || 0));
    if (typeof resp.remaining === 'number') {
      setRemaining(resp.remaining);
    }
    if (resp.remaining && resp.remaining > 0) {
      // schedule next
      timerRef.current = window.setTimeout(() => {
        tickRef.current();
      }, 300);
    } else {
      setIsRunning(false);
    }
  }, []);

  useEffect(() => {
    tickRef.current = tick;
  }, [tick]);

  useEffect(() => {
    if (!isRunning) { return; }
    // start loop
    tick();
    return () => {
      if (timerRef.current) { window.clearTimeout(timerRef.current); }
    };
  }, [isRunning, tick]);

  useEffect(() => {
    // fetch initial remaining
    callWorker(0).then(resp => {
      if (typeof resp.remaining === 'number') {
        setRemaining(resp.remaining);
      }
    });
  }, []);

  if (!isUserSignedIn) { return null; }

  return (
    <Container color="gray" padding="tight" className="p-2!">
      <div className={clsx('flex items-center gap-2 justify-between')}>
        <div className="text-main">
          Background Preview Generation
          <div className="text-dim text-sm">
            {typeof remaining === 'number'
              ? `Remaining: ${remaining} · Processed this session: ${processed}`
              : 'Checking status...'}
            {error && ` · Error: ${error}`}
          </div>
        </div>
        <div className="flex gap-2">
          <LoaderButton
            onClick={() => setIsRunning(true)}
            disabled={isRunning}
            primary
          >
            Start
          </LoaderButton>
          <LoaderButton
            onClick={() => setIsRunning(false)}
            disabled={!isRunning}
          >
            Stop
          </LoaderButton>
          <LoaderButton
            onClick={async () => {
              const resp = await callWorker(0);
              if (typeof resp.remaining === 'number') {
                setRemaining(resp.remaining);
              }
            }}
          >
            Refresh
          </LoaderButton>
        </div>
      </div>
    </Container>
  );
}


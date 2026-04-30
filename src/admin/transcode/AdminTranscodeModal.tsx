'use client';

/* eslint-disable react-hooks/set-state-in-effect, react-hooks/immutability, react-hooks/preserve-manual-memoization */

import Modal from '@/components/Modal';
import Container from '@/components/Container';
import FieldsetWithStatus from '@/components/FieldsetWithStatus';
import LoaderButton from '@/components/primitives/LoaderButton';
import { useCallback, useEffect, useRef, useState } from 'react';

type RunResponse = {
  processed?: number
  claimed?: number
  remaining?: number
  error?: string
};

const callRun = (limit = 1): Promise<RunResponse> =>
  fetch(`/api/transcode/run?limit=${limit}`, { cache: 'no-store' })
    .then(r => r.json())
    .catch(() => ({ error: 'Network error' }));

const callRetryStale = (minutes = 15) =>
  fetch(`/api/transcode/retry-stale?minutes=${minutes}`, { cache: 'no-store' })
    .then(r => r.json())
    .catch(() => ({ error: 'Network error' }));

export default function AdminTranscodeModal({ open, setOpen }: {
  open: boolean
  setOpen: (o: boolean) => void
}) {
  const [isRunning, setIsRunning] = useState(false);
  const [batchSize, setBatchSize] = useState<'1' | '2' | '3'>('1');
  const [adaptive, setAdaptive] = useState<'true' | 'false'>('true');
  const [delayMs, setDelayMs] = useState<'250' | '300' | '500' | '800'>('300');
  const [remaining, setRemaining] = useState<number | undefined>(undefined);
  const [processed, setProcessed] = useState(0);
  const [error, setError] = useState('');
  const [syncCount, setSyncCount] = useState('10');
  const timerRef = useRef<number | null>(null);
  const tickRef = useRef<() => void>(() => undefined);

  const effectiveDelay = () => parseInt((delayMs as any) || '300', 10);

  const schedule = (fn: () => void, ms: number) => {
    timerRef.current = window.setTimeout(fn, ms);
  };

  const retryFailed = async () => {
    setError('');
    const r = await fetch(`/api/transcode/retry-failed?minutes=0`, { cache: 'no-store' })
      .then(r => r.json()).catch(() => ({ error: 'Network error' }));
    if ((r as any)?.error) { setError((r as any).error); }
    const s = await callRun(0);
    if (typeof s.remaining === 'number') setRemaining(s.remaining);
  };

  const tick = useCallback(async () => {
    const limit = parseInt(batchSize, 10);
    const resp = await callRun(limit);
    if (resp.error) {
      setError(resp.error);
      setIsRunning(false);
      return;
    }
    setError('');
    setProcessed(p => p + (resp.processed || 0));
    if (typeof resp.remaining === 'number') { setRemaining(resp.remaining); }
    if (resp.remaining && resp.remaining > 0 && isRunning) {
      const base = effectiveDelay();
      const next = adaptive === 'true'
        ? Math.min(1200, resp.processed ? Math.max(250, base - 50) : base + 100)
        : base;
      schedule(() => { tickRef.current(); }, next);
    } else {
      setIsRunning(false);
    }
  }, [batchSize, adaptive, isRunning, delayMs]);

  useEffect(() => {
    tickRef.current = tick;
  }, [tick]);

  useEffect(() => {
    if (!open) { setIsRunning(false); }
  }, [open]);

  useEffect(() => {
    if (!isRunning) { return; }
    tick();
    return () => { if (timerRef.current) { window.clearTimeout(timerRef.current); } };
  }, [isRunning, tick]);

  useEffect(() => {
    callRun(0).then(r => { if (typeof r.remaining === 'number') setRemaining(r.remaining); });
  }, []);

  return open ? (
    <Modal anchor="center" onClose={() => setOpen(false)}>
      <Container padding="tight" className="p-4 sm:p-6 space-y-4">
        <div className="text-lg font-semibold">Background Preview Generation</div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <FieldsetWithStatus
            label="Batch size"
            value={batchSize}
            onChange={v => setBatchSize((v as any) || '1')}
            selectOptions={[{ value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }]}
          />
          <FieldsetWithStatus
            label="Adaptive throttle"
            value={adaptive}
            onChange={v => setAdaptive((v as any) || 'true')}
            selectOptions={[{ value: 'true', label: 'On' }, { value: 'false', label: 'Off' }]}
          />
          <FieldsetWithStatus
            label="Base delay (ms)"
            value={delayMs}
            onChange={v => setDelayMs((v as any) || '300')}
            selectOptions={[{ value: '250', label: '250' }, { value: '300', label: '300' }, { value: '500', label: '500' }, { value: '800', label: '800' }]}
          />
        </div>
        <div className="flex items-center gap-2">
          <LoaderButton primary onClick={() => setIsRunning(true)} disabled={isRunning}>Start</LoaderButton>
          <LoaderButton onClick={() => setIsRunning(false)} disabled={!isRunning}>Stop</LoaderButton>
          <LoaderButton onClick={async () => {
            const r = await callRun(0);
            if (typeof r.remaining === 'number') setRemaining(r.remaining);
          }}>Refresh</LoaderButton>
        </div>
        <div className="space-y-2">
          <div className="text-sm text-dim">
            {typeof remaining === 'number' ? `Remaining: ${remaining}` : 'Checking ...'} · Processed this session: {processed}
            {error && ` · Error: ${error}`}
          </div>
          <div className="flex items-end gap-2">
            <FieldsetWithStatus
              label="Sync N items"
              value={syncCount}
              onChange={setSyncCount}
              placeholder="10"
              type="text"
            />
            <LoaderButton onClick={async () => {
              const target = Math.max(1, parseInt(syncCount || '0', 10) || 0);
              let done = 0;
              while (done < target) {
                const r = await callRun(Math.min(parseInt(batchSize, 10), 3));
                if (r.error) { setError(r.error); break; }
                setError('');
                setProcessed(p => p + (r.processed || 0));
                if (typeof r.remaining === 'number') setRemaining(r.remaining);
                done += (r.processed || 0);
                if ((r.processed || 0) === 0) { break; }
                await new Promise(res => setTimeout(res, effectiveDelay()));
              }
            }}>Run</LoaderButton>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <LoaderButton onClick={async () => {
            const r = await callRetryStale(15);
            if (r?.error) { setError(r.error); } else { setError(''); }
            const s = await callRun(0);
            if (typeof s.remaining === 'number') setRemaining(s.remaining);
          }}>Retry stale (&gt;15m)</LoaderButton>
          <LoaderButton onClick={retryFailed}>Retry failed</LoaderButton>
          <LoaderButton onClick={() => setOpen(false)}>Close</LoaderButton>
        </div>
      </Container>
    </Modal>
  ) : null;
}




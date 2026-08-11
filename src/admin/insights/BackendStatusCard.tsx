'use client';

import { useEffect, useState } from 'react';
import ScoreCard from '@/components/ScoreCard';
import clsx from 'clsx/lite';

type BackendStatus = {
  configured?: boolean
  connected?: boolean
  pending?: number
  processing?: number
  failed?: number
  error?: string
  processors?: {
    processor_id?: string
    platform?: string
    state?: string
  }[]
  activeJobs?: {
    id?: string
    title?: string
    transcode_status?: string
    transcode_error?: string
  }[]
};

export default function BackendStatusCard() {
  const [status, setStatus] = useState<BackendStatus>();
  useEffect(() => {
    let active = true;
    const refresh = () => fetch('/api/processing/status', { cache: 'no-store' })
      .then(response => response.json())
      .then(data => { if (active) { setStatus(data); } })
      .catch(error => { if (active) { setStatus({ error: error.message }); } });
    void refresh();
    const interval = window.setInterval(refresh, 5_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  const processors = status?.processors || [];
  const jobs = status?.activeJobs || [];
  return <ScoreCard title="Backend processing">
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className={clsx(
          'size-2 rounded-full',
          status?.connected ? 'bg-green-500' : 'bg-red-500',
        )} />
        <strong>Backend Orchestrator</strong>
        <span className="text-dim">
          {!status
            ? 'Connecting…'
            : !status.configured
              ? 'Not configured'
              : status.connected ? 'Connected' : status.error || 'Offline'}
        </span>
        {status?.connected && <>
          <span>Pending {status.pending || 0}</span>
          <span>Processing {status.processing || 0}</span>
          <span>Failed {status.failed || 0}</span>
        </>}
      </div>
      <div className="text-sm">
        <strong>Backend Processors:</strong>{' '}
        {processors.length > 0
          ? `${processors.length} connected (${processors
            .map(item => item.state || 'idle').join(', ')})`
          : 'No active processors'}
      </div>
      {jobs.length > 0 && <div
        className="space-y-1 border-t border-medium pt-3"
      >
        {jobs.map(job => <div key={job.id} className="flex gap-3 text-sm">
          <span className="w-20 shrink-0 capitalize text-dim">
            {job.transcode_status}
          </span>
          <span className="min-w-0 truncate">{job.title || job.id}</span>
          {job.transcode_error &&
            <span className="ml-auto min-w-0 truncate text-dim">
              {job.transcode_error}
            </span>}
        </div>)}
      </div>}
    </div>
  </ScoreCard>;
}

import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth/server';
import { upsertUploadRegistrationHint } from '@/admin/processing/upload-hints';
import { upsertWorkerRegistrationStatus } from '@/admin/processing/server';
import { runProcessingOrchestrator } from '@/processing/orchestrator';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({})) as {
    url?: string
    originalFileName?: string
    title?: string
  };
  const url = body.url?.trim();
  if (!url) {
    return NextResponse.json({ error: 'URL is required' }, { status: 400 });
  }

  const originalFileName = body.originalFileName?.trim() || undefined;
  const title = body.title?.trim() || undefined;

  await upsertUploadRegistrationHint({
    url,
    originalFileName,
    title,
  });
  await upsertWorkerRegistrationStatus({
    url,
    fileName: originalFileName || url.split('/').pop()?.split('?')[0],
    uploadedAt: new Date().toISOString(),
    status: 'detected',
    sourceUrl: url,
    originalFileName,
    title,
    errorMessage: undefined,
  });

  try {
    const result = await runProcessingOrchestrator();
    return NextResponse.json({
      ok: true,
      triggered: result.triggered,
      statusMessage: result.triggered
        ? 'Queued for worker scan'
        : 'Saved upload details; worker cron will retry',
    });
  } catch (error) {
    console.error('Failed to trigger processing orchestrator', error);
    return NextResponse.json({
      ok: true,
      triggered: false,
      statusMessage:
        'Saved upload details; worker trigger failed, cron will retry',
    }, { status: 202 });
  }
}

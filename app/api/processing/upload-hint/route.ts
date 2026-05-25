import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth/server';
import { upsertUploadRegistrationHint } from '@/admin/processing/upload-hints';
import { upsertWorkerRegistrationStatus } from '@/admin/processing/server';
import { getFileNamePartsFromStorageUrl } from '@/platforms/storage';
import { runProcessingOrchestrator } from '@/processing/orchestrator';

export const runtime = 'nodejs';

const deriveTitleFromFileName = (fileName?: string) =>
  fileName
    ?.replace(/\.[^/.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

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
  const { fileExtension, fileName } = getFileNamePartsFromStorageUrl(url);

  await upsertUploadRegistrationHint({
    url,
    originalFileName,
    title,
  });

  await upsertWorkerRegistrationStatus({
    url,
    fileName: originalFileName || fileName || undefined,
    status: 'detected',
    sourceUrl: url,
    originalFileName: originalFileName || fileName || undefined,
    title: title || deriveTitleFromFileName(originalFileName || fileName),
    extension: fileExtension || undefined,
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

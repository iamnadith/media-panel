import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth/server';
import { upsertUploadRegistrationHint } from '@/admin/processing/upload-hints';
import { upsertWorkerRegistrationStatus } from '@/admin/processing/server';
import { getFileNamePartsFromStorageUrl } from '@/platforms/storage';
import { runProcessingOrchestrator } from '@/processing/orchestrator';

export const runtime = 'nodejs';

const trimToUndefined = (value?: string | null) => {
  const normalized = value?.trim();
  return normalized ? normalized : undefined;
};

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

  const body = await req.json().catch(() => ({} as {
    url?: string
    title?: string
    originalFileName?: string
  }));

  const url = trimToUndefined(body.url);
  if (!url) {
    return NextResponse.json({ error: 'URL is required' }, { status: 400 });
  }

  const uploadFileParts = getFileNamePartsFromStorageUrl(url);
  const originalFileName =
    trimToUndefined(body.originalFileName) ||
    uploadFileParts.fileName;
  const title =
    trimToUndefined(body.title) ||
    deriveTitleFromFileName(originalFileName) ||
    deriveTitleFromFileName(uploadFileParts.fileName);
  const uploadedAt = new Date().toISOString();

  await upsertUploadRegistrationHint({
    url,
    originalFileName,
    title,
  });

  await upsertWorkerRegistrationStatus({
    url,
    fileName: originalFileName,
    uploadedAt,
    status: 'detected',
    sourceUrl: url,
    originalFileName,
    title,
    extension:
      uploadFileParts.fileExtension ||
      originalFileName?.split('.').pop()?.toLowerCase(),
  });

  try {
    const result = await runProcessingOrchestrator();
    return NextResponse.json({
      ok: true,
      status: 'queued',
      statusMessage: result.triggered
        ? 'Queued for worker registration'
        : 'Queued for worker scan',
      triggered: result.triggered,
      registeringUrls: result.triggered
        ? result.registeringUrls ?? []
        : [],
      url,
    });
  } catch (error: any) {
    const message = error?.message || 'Worker handoff failed';
    return NextResponse.json(
      {
        error: message,
        status: 'error',
        statusMessage: message,
        url,
      },
      { status: 502 },
    );
  }
}

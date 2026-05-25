import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth/server';
import { upsertUploadRegistrationHint } from '@/admin/processing/upload-hints';
import {
  isDatabaseQuotaExceededError,
  normalizeDatabaseErrorMessage,
} from '@/db/errors';
import { getFileNamePartsFromStorageUrl } from '@/platforms/storage';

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

  try {
    await upsertUploadRegistrationHint({
      url,
      originalFileName,
      title,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: true,
        degraded: true,
        status: 'queued',
        statusMessage: isDatabaseQuotaExceededError(error)
          ? 'Waiting for database recovery'
          : 'Queued for worker scan',
        warning: normalizeDatabaseErrorMessage(
          error,
          'Unable to update worker registration state',
        ),
        triggered: false,
        registeringUrls: [],
        url,
      },
      { status: 202 },
    );
  }

  return NextResponse.json({
    ok: true,
    status: 'queued',
    statusMessage: 'Queued for worker scan',
    triggered: false,
    registeringUrls: [],
    url,
    uploadedAt,
  });
}

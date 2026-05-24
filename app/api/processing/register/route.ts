import { NextRequest, NextResponse } from 'next/server';
import { isAutomationApiAuthorized } from '@/auth/api';
import {
  clearWorkerRegistrationStatusForUrl,
  getActiveWorkerRegistrationUploads,
} from '@/admin/processing/server';
import { getFileNamePartsFromStorageUrl } from '@/platforms/storage';
import { registerUploadForAutomation } from '@/media/actions';
import {
  generateLocalNaivePostgresString,
  generateLocalPostgresString,
} from '@/utility/date';

export const runtime = 'nodejs';
const GENERATED_MEDIA_ID_PATTERN = /^\d{12}$/;

const isGeneratedFileName = (fileName?: string) => {
  const base = fileName
    ?.replace(/\.[^/.]+$/, '')
    .trim();
  return Boolean(base && GENERATED_MEDIA_ID_PATTERN.test(base));
};

const deriveTitleFromFileName = (fileName?: string) =>
  (() => {
    const normalized = fileName
      ?.replace(/\.[^/.]+$/, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!normalized || GENERATED_MEDIA_ID_PATTERN.test(normalized)) {
      return undefined;
    }
    return normalized;
  })();

const trimToUndefined = (value?: string | null) => {
  const normalized = value?.trim();
  return normalized ? normalized : undefined;
};

const normalizeOverwriteTargetUrls = (
  value?: {
    url?: string | null
    posterUrl?: string | null
    previewUrl?: string | null
  } | null,
) => {
  const url = trimToUndefined(value?.url);
  if (!url) {
    return undefined;
  }
  return {
    url,
    posterUrl: trimToUndefined(value?.posterUrl),
    previewUrl: trimToUndefined(value?.previewUrl),
  };
};

export async function GET(req: NextRequest) {
  if (!await isAutomationApiAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const url = new URL(req.url);
  const limitParam = url.searchParams.get('limit');
  const rawLimit = parseInt(limitParam || '1', 10);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(rawLimit, 0), 5)
    : 1;

  try {
    const detectedUploads = await getActiveWorkerRegistrationUploads();
    const batch = detectedUploads.slice(0, limit);

    let processed = 0;
    const results: {
      url: string
      status: 'added' | 'skipped' | 'error'
      message?: string
    }[] = [];

    for (const upload of batch) {
      const uploadFileName = getFileNamePartsFromStorageUrl(upload.url).fileName;
      const originalFileNameCandidate =
        upload.originalFileName ||
        upload.fileName ||
        uploadFileName;
      const originalFileName = isGeneratedFileName(originalFileNameCandidate)
        ? undefined
        : originalFileNameCandidate;
      const title =
        upload.title?.trim() ||
        deriveTitleFromFileName(originalFileNameCandidate) ||
        deriveTitleFromFileName(uploadFileName);

      try {
        await registerUploadForAutomation({
          url: upload.url,
          ...(title ? { title } : {}),
          ...(originalFileName ? { originalFileName } : {}),
          takenAtLocal: generateLocalPostgresString(),
          takenAtNaiveLocal: generateLocalNaivePostgresString(),
          shouldRevalidateAllKeysAndPaths: true,
        });
        await clearWorkerRegistrationStatusForUrl(upload.url);
        processed += 1;
        results.push({
          url: upload.url,
          status: 'added',
        });
      } catch (error: any) {
        const message = error?.message || 'Registration failed';
        const status = /already added/i.test(message)
          ? 'skipped'
          : 'error';
        if (status === 'skipped') {
          await clearWorkerRegistrationStatusForUrl(upload.url);
        }
        results.push({
          url: upload.url,
          status,
          message,
        });
      }
    }

    const remaining = Math.max(detectedUploads.length - batch.length, 0);
    return NextResponse.json({
      processed,
      scanned: detectedUploads.length,
      attempted: batch.length,
      remaining,
      results,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Registration worker failed' },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  if (!await isAutomationApiAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({} as {
    url?: string
    title?: string
    originalFileName?: string
    overwriteMediaId?: string
    preferredFileNameBase?: string
    overwriteTargetUrls?: {
      url?: string | null
      posterUrl?: string | null
      previewUrl?: string | null
    } | null
  }));

  const url = trimToUndefined(body.url);
  if (!url) {
    return NextResponse.json({ error: 'URL is required' }, { status: 400 });
  }

  const originalFileName = trimToUndefined(body.originalFileName);
  const uploadFileName = getFileNamePartsFromStorageUrl(url).fileName;
  const title =
    trimToUndefined(body.title) ||
    deriveTitleFromFileName(originalFileName) ||
    deriveTitleFromFileName(uploadFileName);
  const overwriteMediaId = trimToUndefined(body.overwriteMediaId);
  const preferredFileNameBase = trimToUndefined(body.preferredFileNameBase);
  const overwriteTargetUrls = normalizeOverwriteTargetUrls(body.overwriteTargetUrls);

  let statusMessage = 'Queued';

  try {
    await registerUploadForAutomation({
      url,
      ...(title ? { title } : {}),
      ...(originalFileName ? { originalFileName } : {}),
      ...(overwriteMediaId ? { overwriteMediaId } : {}),
      ...(preferredFileNameBase ? { preferredFileNameBase } : {}),
      ...(overwriteTargetUrls ? { overwriteTargetUrls } : {}),
      takenAtLocal: generateLocalPostgresString(),
      takenAtNaiveLocal: generateLocalNaivePostgresString(),
      shouldRevalidateAllKeysAndPaths: true,
      onStreamUpdate: nextStatusMessage => {
        const normalized = trimToUndefined(nextStatusMessage);
        if (normalized) {
          statusMessage = normalized;
        }
      },
    });

    await clearWorkerRegistrationStatusForUrl(url).catch(() => undefined);

    return NextResponse.json({
      ok: true,
      status: 'added',
      statusMessage,
      url,
    });
  } catch (error: any) {
    const message = error?.message || 'Registration failed';
    return NextResponse.json(
      { error: message, status: 'error', statusMessage: message, url },
      { status: 500 },
    );
  }
}

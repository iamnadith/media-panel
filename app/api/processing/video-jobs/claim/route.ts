import { NextRequest, NextResponse } from 'next/server';
import { isAutomationApiAuthorized } from '@/auth/api';
import {
  claimPendingVideoTranscodes,
  countPendingVideoTranscodes,
  getMedia,
  markTranscodeFailed,
} from '@/media/query';
import { getFileNamePartsFromStorageUrl } from '@/platforms/storage';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  if (!await isAutomationApiAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const url = new URL(req.url);
  const rawLimit = parseInt(url.searchParams.get('limit') || '1', 10);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(rawLimit, 0), 3)
    : 1;

  try {
    const claimedIds = limit > 0 ? await claimPendingVideoTranscodes(limit) : [];
    const jobs = await Promise.all(claimedIds.map(async id => {
      const photo = await getMedia(id, true);
      if (!photo) {
        await markTranscodeFailed(id).catch(() => undefined);
        return undefined;
      }
      const { fileNameBase } = getFileNamePartsFromStorageUrl(photo.url);
      return {
        photoId: photo.id,
        sourceUrl: photo.url,
        fileNameBase,
        existingPosterUrl: photo.posterUrl,
        existingPreviewUrl: photo.previewUrl,
        originalExtension: photo.extension,
      };
    }));

    const remaining = await countPendingVideoTranscodes();
    return NextResponse.json({
      claimed: jobs.filter(Boolean).length,
      remaining,
      jobs: jobs.filter(Boolean),
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Claim failed' },
      { status: 500 },
    );
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { isAutomationApiAuthorized } from '@/auth/api';
import { getMedia, updateMedia } from '@/media/query';
import { convertMediaToMediaDbInsert } from '@/media';
import { revalidateAllKeysAndPaths } from '@/media/cache';

export const runtime = 'nodejs';

type CompletePayload = {
  photoId?: string
  posterUrl?: string
  previewUrl?: string
  durationSeconds?: number
  frameRate?: number
  mediaWidth?: number
  mediaHeight?: number
  transcodeStatus?: 'ready' | 'failed'
  transcodeError?: string
};

export async function POST(req: NextRequest) {
  if (!await isAutomationApiAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({})) as CompletePayload;
  const photoId = body.photoId?.trim();
  if (!photoId) {
    return NextResponse.json({ error: 'photoId is required' }, { status: 400 });
  }

  try {
    const photo = await getMedia(photoId, true);
    if (!photo) {
      return NextResponse.json({ error: 'Media not found' }, { status: 404 });
    }

    const updated = convertMediaToMediaDbInsert(photo);
    updated.posterUrl = body.posterUrl;
    updated.previewUrl = body.previewUrl;
    updated.durationSeconds = body.durationSeconds;
    updated.frameRate = body.frameRate;
    updated.mediaWidth = body.mediaWidth;
    updated.mediaHeight = body.mediaHeight;
    updated.transcodeStatus = body.transcodeStatus ?? 'ready';
    updated.transcodeError = body.transcodeError;
    if (updated.mediaWidth && updated.mediaHeight) {
      updated.aspectRatio = updated.mediaWidth / updated.mediaHeight;
    }

    await updateMedia(updated);
    revalidateAllKeysAndPaths();
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Complete failed' },
      { status: 500 },
    );
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { isAutomationApiAuthorized } from '@/auth/api';
import { getMedia, updateMedia } from '@/media/query';
import { convertMediaToMediaDbInsert } from '@/media';
import { revalidateAllKeysAndPaths } from '@/media/cache';

export const runtime = 'nodejs';

type FailPayload = {
  photoId?: string
  transcodeError?: string
};

export async function POST(req: NextRequest) {
  if (!await isAutomationApiAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({})) as FailPayload;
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
    updated.transcodeStatus = 'failed';
    updated.transcodeError = body.transcodeError || 'Background processing failed';
    await updateMedia(updated);
    revalidateAllKeysAndPaths();
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Fail callback failed' },
      { status: 500 },
    );
  }
}

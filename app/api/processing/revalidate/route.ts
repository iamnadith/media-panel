import { NextRequest, NextResponse } from 'next/server';
import { isAutomationApiAuthorized } from '@/auth/api';
import { revalidateAllKeysAndPaths, revalidateMedia } from '@/media/cache';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  if (!await isAutomationApiAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({})) as { photoId?: string };
  const photoId = body.photoId?.trim();

  if (photoId) {
    revalidateMedia(photoId);
  } else {
    revalidateAllKeysAndPaths();
  }

  return NextResponse.json({ ok: true, photoId: photoId || null });
}

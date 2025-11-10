import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth/server';
import { countPendingVideoTranscodes, claimPendingVideoTranscodes, markTranscodeFailed } from '@/photo/query';
import { syncPhotoAction } from '@/photo/actions';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const url = new URL(req.url);
  const limitParam = url.searchParams.get('limit');
  const raw = parseInt(limitParam || '1', 10);
  const limit = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 3) : 1;

  try {
    const claimedIds = limit > 0 ? await claimPendingVideoTranscodes(limit) : [];
    let processed = 0;
    if (claimedIds.length > 0) {
      for (const id of claimedIds) {
        try {
          await syncPhotoAction(id, { isBatch: true });
          processed += 1;
        } catch (error) {
          // Mark failed so it can be retried later
          await markTranscodeFailed(id).catch(() => undefined);
        }
      }
    }
    const remaining = await countPendingVideoTranscodes();
    return NextResponse.json({ processed, remaining, claimed: claimedIds.length });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Worker failed' }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth/server';
import { retryStaleProcessing } from '@/photo/query';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const url = new URL(req.url);
  const minutesParam = url.searchParams.get('minutes');
  const minutesRaw = parseInt(minutesParam || '15', 10);
  const minutes = Number.isFinite(minutesRaw) ? Math.max(minutesRaw, 1) : 15;
  try {
    const updated = await retryStaleProcessing(minutes);
    return NextResponse.json({ updated, minutes });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed to retry stale' }, { status: 500 });
  }
}


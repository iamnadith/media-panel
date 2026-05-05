import { NextRequest, NextResponse } from 'next/server';
import { isAutomationApiAuthorized } from '@/auth/api';
import { retryStaleProcessing, countPendingVideoTranscodes } from '@/media/query';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  if (!await isAutomationApiAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const url = new URL(req.url);
  const minutes = Math.max(1, parseInt(url.searchParams.get('minutes') || '15', 10) || 15);
  try {
    const updated = await retryStaleProcessing(minutes);
    const remaining = await countPendingVideoTranscodes();
    return NextResponse.json({ updated, remaining });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Retry failed' }, { status: 500 });
  }
}


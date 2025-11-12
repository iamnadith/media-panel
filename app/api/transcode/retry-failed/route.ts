import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth/server';
import { query } from '@/platforms/postgres';
import { countPendingVideoTranscodes } from '@/photo/query';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const url = new URL(req.url);
  const minutesRaw = url.searchParams.get('minutes');
  const minutes = Number.isFinite(parseInt(minutesRaw || '', 10)) ? parseInt(minutesRaw || '0', 10) : 0;
  try {
    // Optionally only retry failures older than N minutes if minutes>0
    const condition = minutes > 0
      ? `AND updated_at < (now() - ('${minutes}' || ' minutes')::interval)`
      : '';
    const { rowCount } = await query(
      `UPDATE photos SET transcode_status='pending', updated_at=now()
       WHERE media_type='video' AND transcode_status='failed' ${condition}`,
    );
    const remaining = await countPendingVideoTranscodes();
    return NextResponse.json({ updated: rowCount || 0, remaining });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Retry failed' }, { status: 500 });
  }
}


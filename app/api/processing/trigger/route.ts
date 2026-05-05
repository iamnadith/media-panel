import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth/server';
import { triggerProcessingOrchestrator } from '@/processing/orchestrator';

export const runtime = 'nodejs';

export async function POST(_req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const triggered = await triggerProcessingOrchestrator();
    if (!triggered) {
      return NextResponse.json(
        { error: 'Processing orchestrator is not configured' },
        { status: 503 },
      );
    }
    return NextResponse.json({ triggered });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Processing trigger failed' },
      { status: 502 },
    );
  }
}

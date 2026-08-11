import { NextResponse } from 'next/server';
import { isSessionAuthorized } from '@/auth/api';
import {
  BACKEND_ORCHESTRATOR_BASE_URL,
  BACKEND_ORCHESTRATOR_SHARED_SECRET,
} from '@/app/config';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!await isSessionAuthorized('edit')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!BACKEND_ORCHESTRATOR_BASE_URL ||
    !BACKEND_ORCHESTRATOR_SHARED_SECRET) {
    return NextResponse.json({ configured: false });
  }
  try {
    const response = await fetch(
      `${BACKEND_ORCHESTRATOR_BASE_URL.replace(/\/+$/, '')}/status`,
      {
        headers: {
          Authorization: `Bearer ${BACKEND_ORCHESTRATOR_SHARED_SECRET}`,
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(10_000),
      },
    );
    const data = await response.json().catch(() => ({}));
    return NextResponse.json(
      response.ok
        ? { configured: true, connected: true, ...data }
        : { configured: true, connected: false, error: data.error },
      { status: response.ok ? 200 : 502 },
    );
  } catch (error) {
    return NextResponse.json({
      configured: true,
      connected: false,
      error: error instanceof Error ? error.message : 'Connection failed',
    }, { status: 502 });
  }
}

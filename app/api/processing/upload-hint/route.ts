import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth/server';
import { upsertUploadRegistrationHint } from '@/admin/processing/upload-hints';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({})) as {
    url?: string
    originalFileName?: string
    title?: string
  };
  const url = body.url?.trim();
  if (!url) {
    return NextResponse.json({ error: 'URL is required' }, { status: 400 });
  }

  await upsertUploadRegistrationHint({
    url,
    originalFileName: body.originalFileName?.trim() || undefined,
    title: body.title?.trim() || undefined,
  });

  return NextResponse.json({ ok: true });
}

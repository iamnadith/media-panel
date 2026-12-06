import { GET as authGet, POST as authPost } from '@/auth/server';
import { isLocalAuthBypassRequested } from '@/auth/local-audit-bypass';
import { withoutAuthSessionCookieWrites } from '@/auth/session-cookies';
import { NextRequest, NextResponse } from 'next/server';

const blockedInAuditMode = () => NextResponse.json(
  { error: 'Auth endpoints are disabled in local audit mode' },
  { status: 403 },
);

export const GET = async (request: NextRequest) => {
  if (isLocalAuthBypassRequested()) { return blockedInAuditMode(); }
  const response = await authGet(request);
  return request.nextUrl.pathname === '/api/auth/session'
    ? withoutAuthSessionCookieWrites(response) : response;
};

export const POST = async (request: NextRequest) => {
  if (isLocalAuthBypassRequested()) { return blockedInAuditMode(); }
  const response = await authPost(request);
  return request.nextUrl.pathname === '/api/auth/session'
    ? withoutAuthSessionCookieWrites(response) : response;
};

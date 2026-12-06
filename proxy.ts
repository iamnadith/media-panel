import { auth } from './src/auth/server';
import { withRequestPageAccess } from './src/auth/request-page-access';
import { isAuthSessionCookie, withoutAuthSessionCookieWrites } from './src/auth/session-cookies';
import { NextRequest, NextResponse } from 'next/server';
import type { NextApiRequest, NextApiResponse } from 'next';
import { withShuffleSession } from './src/media/sort/shuffle';
import {
  isLocalAuditReadApiPath,
  isLocalAuthBypassRequested,
  isLoopbackHostname,
} from './src/auth/local-audit-bypass';

export function proxy(req: NextRequest, res:NextResponse) {
  const isApiRequest = req.nextUrl.pathname.startsWith('/api/');
  if (isLocalAuthBypassRequested()) {
    if (!isLoopbackHostname(req.nextUrl.hostname)) {
      return NextResponse.json(
        { error: 'Local audit mode is bound to loopback' },
        { status: 403 },
      );
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      return NextResponse.json(
        { error: 'Local audit mode is read-only' },
        { status: 403 },
      );
    }
    if (isApiRequest && !isLocalAuditReadApiPath(req.nextUrl.pathname)) {
      return NextResponse.json(
        { error: 'This API is unavailable in local audit mode' },
        { status: 403 },
      );
    }
    if (req.nextUrl.pathname === '/admin' ||
        req.nextUrl.pathname.startsWith('/admin/')) {
      return NextResponse.json(
        { error: 'Admin pages are disabled in local audit mode because they can write to the configured database' },
        { status: 403 },
      );
    }
    if (isApiRequest) { return NextResponse.next(); }
  }
  // Grid pagination follows the same site visibility and session rules as
  // the grid page. Other API routes enforce their own authorization.
  if (isApiRequest && req.nextUrl.pathname !== '/api/media/grid-page') {
    return NextResponse.next();
  }
  // The crawler policy is public and handles site visibility separately.
  if (req.nextUrl.pathname === '/robots.txt') { return NextResponse.next(); }
  // These pages already check installation and registration settings. For
  // anonymous reads there is no session for the proxy to resolve first.
  // Auth.js can split either session cookie across numbered chunks.
  if (
    (req.method === 'GET' || req.method === 'HEAD') &&
    (req.nextUrl.pathname === '/sign-in' || req.nextUrl.pathname === '/sign-up') &&
    !req.cookies.getAll().some(({ name }) => isAuthSessionCookie(name))
  ) {
    return withShuffleSession(req, NextResponse.next());
  }
  // An earlier navigation or grid request can finish after sign-out.
  // Only explicit auth operations may write the session cookie.
  return withRequestPageAccess(async () => withoutAuthSessionCookieWrites(await auth(
    req as unknown as NextApiRequest,
    res as unknown as NextApiResponse,
  ) as unknown as Response));
}

export const config = {
  // Excludes:
  // - /_next/static*
  // - /favicon.ico + /favicons/*
  matcher: ['/((?!_next/static|favicon.ico$|favicons/).*)'],
};

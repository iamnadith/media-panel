import { NextResponse } from 'next/server';
import { auth } from '@/auth/server';
import { isVerifiedSession } from '@/auth/session';
import { isLocalAuthBypassEnabled } from '@/auth/local-audit-bypass';
import { getActiveUserFavoriteMediaIds, setUserFavorite } from '@/auth/users';

const headers = { 'Cache-Control': 'private, no-store' };

const getFavoriteAccountId = async (expectedAccount: string | null) => {
  const session = await auth();
  if (!isVerifiedSession(session) || (expectedAccount !== null &&
    (!session.user.email || encodeURIComponent(session.user.email) !== expectedAccount))) {
    throw new Error('Unauthorized');
  }
  return session.user.id;
};

export async function GET(request: Request) {
  if (isLocalAuthBypassEnabled()) { return NextResponse.json([], { headers }); }
  try {
    const accountId = await getFavoriteAccountId(request.headers.get('x-favorites-account'));
    return NextResponse.json(await getActiveUserFavoriteMediaIds(accountId), { headers });
  } catch (error) {
    const unauthorized = error instanceof Error && error.message === 'Unauthorized';
    return NextResponse.json({ error: unauthorized ? 'Unauthorized' : 'Could not load favorites' }, {
      status: unauthorized ? 401 : 503,
      headers,
    });
  }
}

export async function POST(request: Request) {
  // Require a non-simple, same-site request and bind the write to the
  // account that initiated it, even if the session has since changed.
  const accountHeader = request.headers.get('x-favorites-account');
  const fetchSite = request.headers.get('sec-fetch-site');
  if (isLocalAuthBypassEnabled() || !accountHeader ||
      (fetchSite !== null && fetchSite !== 'same-origin')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers });
  }
  const body = await request.json().catch(() => undefined);
  if (typeof body?.mediaId !== 'string' || !body.mediaId || body.mediaId.length > 256 ||
      typeof body?.isFavorite !== 'boolean') {
    return NextResponse.json({ error: 'Invalid favorite' }, { status: 400, headers });
  }
  try {
    const accountId = await getFavoriteAccountId(accountHeader);
    const isFavorite = await setUserFavorite(accountId, body.mediaId, body.isFavorite);
    return NextResponse.json({ isFavorite }, { headers });
  } catch (error) {
    const unauthorized = error instanceof Error && error.message === 'Unauthorized';
    return NextResponse.json({ error: unauthorized ? 'Unauthorized' : 'Could not save favorite' }, {
      status: unauthorized ? 401 : 503,
      headers,
    });
  }
}

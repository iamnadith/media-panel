import { NextResponse } from 'next/server';
import { getPersonalFavoriteIdsAction, setPersonalFavoriteAction } from '@/auth/actions';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  try {
    const expectedAccount = request.headers.get('x-favorites-account') ?? undefined;
    return NextResponse.json(await getPersonalFavoriteIdsAction(expectedAccount), { headers });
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
  if (!accountHeader || (fetchSite !== null && fetchSite !== 'same-origin')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers });
  }
  const body = await request.json().catch(() => undefined);
  if (typeof body?.mediaId !== 'string' || !body.mediaId || body.mediaId.length > 256 ||
      typeof body?.isFavorite !== 'boolean') {
    return NextResponse.json({ error: 'Invalid favorite' }, { status: 400, headers });
  }
  try {
    const isFavorite = await setPersonalFavoriteAction(
      body.mediaId, body.isFavorite, decodeURIComponent(accountHeader),
    );
    return NextResponse.json({ isFavorite }, { headers });
  } catch (error) {
    const unauthorized = error instanceof Error && error.message === 'Unauthorized';
    return NextResponse.json({ error: unauthorized ? 'Unauthorized' : 'Could not save favorite' }, {
      status: unauthorized ? 401 : 503,
      headers,
    });
  }
}

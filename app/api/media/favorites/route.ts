import { NextResponse } from 'next/server';
import { getPersonalFavoriteIdsAction } from '@/auth/actions';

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

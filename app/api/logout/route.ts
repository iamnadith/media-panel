import { signOut } from '@/auth/server';

export async function POST(request: Request) {
  const origin = request.headers.get('origin');
  const fetchSite = request.headers.get('sec-fetch-site');
  const forwardedHost = request.headers.get('x-forwarded-host');
  const host = forwardedHost ?? request.headers.get('host');
  const protocol = request.headers.get('x-forwarded-proto') ??
    new URL(request.url).protocol.replace(':', '');
  const expectedOrigin = host ? `${protocol}://${host}` : undefined;
  if ((fetchSite && fetchSite !== 'same-origin') ||
      (!fetchSite && origin && expectedOrigin && origin !== expectedOrigin)) {
    return Response.json({ error: 'Invalid logout request' }, { status: 403 });
  }
  await signOut({ redirect: false });
  return new Response(null, { status: 204 });
}

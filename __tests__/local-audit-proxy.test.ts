import type { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth/server';
import { proxy, config } from '../proxy';

jest.mock('next/server', () => ({
  NextResponse: {
    json: (_body: unknown, init: { status: number }) => ({ status: init.status }),
    next: () => ({ status: 200 }),
  },
}));
jest.mock('../src/auth/server', () => ({ auth: jest.fn(() => mockAuthResponse()) }));

function mockAuthResponse(cookies: string[] = [], init?: ResponseInit) {
  const response = new Response(null, init);
  Object.defineProperty(response.headers, 'getSetCookie', { value: () => cookies });
  return response;
}

const env = process.env as unknown as Record<string, string | undefined>;
const oldNodeEnv = env.NODE_ENV;
const oldBypass = env.MEDIA_PANEL_LOCAL_AUTH_BYPASS;

afterEach(() => {
  jest.clearAllMocks();
  if (oldNodeEnv === undefined) { delete env.NODE_ENV; }
  else { env.NODE_ENV = oldNodeEnv; }
  if (oldBypass === undefined) { delete env.MEDIA_PANEL_LOCAL_AUTH_BYPASS; }
  else { env.MEDIA_PANEL_LOCAL_AUTH_BYPASS = oldBypass; }
});

const runProxy = (url: string, method = 'GET', cookieNames: string[] = []) => {
  const nextUrl = new URL(url);
  const cookies = { get: () => undefined, getAll: () => cookieNames.map(name => ({ name })) };
  return proxy({ nextUrl, method, cookies, headers: new Headers() } as unknown as NextRequest,
    undefined as unknown as NextResponse) as unknown as { status: number };
};

it('denies admin pages and write-capable NextAuth APIs in local audit mode', () => {
  env.NODE_ENV = 'development';
  env.MEDIA_PANEL_LOCAL_AUTH_BYPASS = '1';

  expect(runProxy('http://localhost/admin/processing').status).toBe(403);
  expect(runProxy('http://localhost/api/auth/providers').status).toBe(200);
  expect(runProxy('http://localhost/api/auth/session').status).toBe(200);
  expect(runProxy('http://localhost/api/auth/callback/google').status).toBe(403);
  expect(auth).not.toHaveBeenCalled();
});

it('delegates anonymous auth page reads to their existing page guards', () => {
  env.NODE_ENV = 'production';
  delete env.MEDIA_PANEL_LOCAL_AUTH_BYPASS;

  expect(runProxy('https://media.example/sign-in', 'GET', ['theme']).status).toBe(200);
  expect(runProxy('https://media.example/sign-up', 'HEAD').status).toBe(200);
  expect(auth).not.toHaveBeenCalled();

  runProxy('https://media.example/sign-in', 'POST');
  runProxy('https://media.example/sign-up', 'GET', ['authjs.session-token']);
  runProxy('https://media.example/sign-in', 'GET', ['__Secure-authjs.session-token.0']);
  runProxy('https://media.example/sign-up/extra', 'GET');
  expect(auth).toHaveBeenCalledTimes(4);
});

it('allows only the intended read API in local-audit mode', () => {
  env.NODE_ENV = 'development';
  env.MEDIA_PANEL_LOCAL_AUTH_BYPASS = '1';

  expect(runProxy('http://localhost/api/site-info').status).toBe(200);
  expect(runProxy('http://localhost/api/auth/state').status).toBe(200);
  expect(runProxy('http://localhost/api/auth/state', 'POST').status).toBe(403);
  expect(runProxy('http://localhost/api/media/grid-page').status).toBe(200);
  expect(runProxy('http://localhost/api/media/favorites').status).toBe(200);
  expect(runProxy('http://localhost/api/media/favorites', 'POST').status).toBe(403);
  expect(runProxy('http://localhost/api/site-info', 'POST').status).toBe(403);
});

it('authorizes grid pagination without renewing the session cookie', async () => {
  env.NODE_ENV = 'production';
  delete env.MEDIA_PANEL_LOCAL_AUTH_BYPASS;

  const response = mockAuthResponse([
    'authjs.session-token=renewed; Path=/',
    '__Secure-authjs.session-token.0=chunk; Secure; Path=/',
    'media-sort=shuffle; Path=/',
  ], { status: 307, headers: { location: '/grid' } });
  jest.mocked(auth).mockReturnValueOnce(Promise.resolve(response) as never);
  const request = await runProxy('https://media.example/api/media/grid-page') as Response;
  expect(auth).toHaveBeenCalledTimes(1);
  expect(request.status).toBe(307);
  expect(request.headers.get('location')).toBe('/grid');
  expect(request.headers.get('set-cookie')).toBe('media-sort=shuffle; Path=/');
});

it('keeps normal API requests outside NextAuth middleware', () => {
  env.NODE_ENV = 'production';
  delete env.MEDIA_PANEL_LOCAL_AUTH_BYPASS;

  expect(runProxy('http://media.example/api/site-info').status).toBe(200);
  expect(auth).not.toHaveBeenCalled();
  expect(config.matcher[0]).not.toContain('api$');
});

it('exempts robots.txt and retains sitemap and manifest authorization', () => {
  env.NODE_ENV = 'production';
  delete env.MEDIA_PANEL_LOCAL_AUTH_BYPASS;

  expect(runProxy('http://media.example/robots.txt').status).toBe(200);
  expect(auth).not.toHaveBeenCalled();

  runProxy('http://media.example/sitemap.xml');
  runProxy('http://media.example/site.webmanifest');
  runProxy('http://media.example/robots.txt/anything');
  expect(auth).toHaveBeenCalledTimes(3);
});

import { NextRequest } from 'next/server';
import { HEAD, GET } from '../app/api/media/full-video/route';
import { isSessionAuthorized } from '@/auth/api';
import { driveCreatePresignedDownload } from '@/platforms/storage/drive-gateway';

jest.mock('../src/auth/api', () => ({ isSessionAuthorized: jest.fn() }));
jest.mock('../src/platforms/storage/drive-gateway', () => ({
  isUrlFromDrive: (url: string) => url.startsWith('https://drive.test/storage/b/'),
  driveKeyFromUrl: (url: string) => new URL(url).pathname.slice('/storage/b/'.length),
  driveCreatePresignedDownload: jest.fn(),
}));

const sign = jest.mocked(driveCreatePresignedDownload);
const storageFetch = jest.spyOn(global, 'fetch');
const request = (name: string, verify = false) => {
  const url = new URL('https://panel.test/api/media/full-video');
  url.searchParams.set('url', 'https://drive.test/storage/b/' + name);
  if (verify) { url.searchParams.set('verify', '1'); }
  return new NextRequest(url);
};

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(isSessionAuthorized).mockResolvedValue(true);
});
afterEach(() => { jest.useRealTimers(); });
afterAll(() => { storageFetch.mockRestore(); });

it('issues a fresh delivery URL when the player renews five minutes before expiry', async () => {
  jest.useFakeTimers();
  sign.mockResolvedValueOnce({ url: 'https://delivery.test/first' });
  sign.mockResolvedValueOnce({ url: 'https://delivery.test/second' });
  const first = await HEAD(request('renew.mp4'));
  expect((await GET(request('renew.mp4'))).headers.get('location'))
    .toBe(first.headers.get('x-media-signed-download'));
  jest.setSystemTime(Number(first.headers.get('x-media-signed-download-expires-at')) - 300_000);
  const renewed = await HEAD(request('renew.mp4'));
  expect(renewed.headers.get('x-media-signed-download')).toBe('https://delivery.test/second');
  expect(sign).toHaveBeenCalledTimes(2);
});

it('re-signs a failed delivery immediately when playback requests a refresh', async () => {
  sign.mockResolvedValueOnce({ url: 'https://delivery.test/failed' });
  sign.mockResolvedValueOnce({ url: 'https://delivery.test/recovered' });
  expect((await GET(request('retry.mp4'))).headers.get('location'))
    .toBe('https://delivery.test/failed');
  const retry = request('retry.mp4');
  retry.nextUrl.searchParams.set('refresh', '1');
  expect((await GET(retry)).headers.get('location'))
    .toBe('https://delivery.test/recovered');
  expect((await GET(request('retry.mp4'))).headers.get('location'))
    .toBe('https://delivery.test/recovered');
  expect(sign).toHaveBeenCalledTimes(2);
});

it('shares simultaneous refreshes and re-signs on the next retry after they finish', async () => {
  let complete!: (value: { url: string }) => void;
  sign.mockResolvedValueOnce({ url: 'https://delivery.test/initial' })
    .mockReturnValueOnce(new Promise(resolve => { complete = resolve; }))
    .mockResolvedValueOnce({ url: 'https://delivery.test/new-attempt' });
  await GET(request('concurrent-retry.mp4'));
  const retry = () => {
    const req = request('concurrent-retry.mp4');
    req.nextUrl.searchParams.set('refresh', '1');
    return GET(req);
  };
  const first = retry();
  const second = retry();
  await Promise.resolve();
  expect(sign).toHaveBeenCalledTimes(2);
  complete({ url: 'https://delivery.test/fresh' });
  const results = await Promise.all([first, second]);
  expect(results.map(result => result.headers.get('location')))
    .toEqual(['https://delivery.test/fresh', 'https://delivery.test/fresh']);
  expect((await retry()).headers.get('location')).toBe('https://delivery.test/new-attempt');
  expect(sign).toHaveBeenCalledTimes(3);
});

it('keeps a recently reused signing result when the cache reaches capacity', async () => {
  sign.mockImplementation(async key => ({ url: `https://delivery.test/${key}` }));
  const frequentlyPlayed = 'frequently-played.mp4';
  await GET(request(frequentlyPlayed));
  for (let index = 0; index < 512; index++) {
    if (index === 256) { await GET(request(frequentlyPlayed)); }
    await GET(request(`cache-capacity-${index}.mp4`));
  }
  await GET(request(frequentlyPlayed));
  expect(sign.mock.calls.filter(([key]) => key === frequentlyPlayed)).toHaveLength(1);
});

it('reuses the playback signature after warmup verifies the file', async () => {
  let finish!: (response: Response) => void;
  let started!: () => void;
  const checking = new Promise<void>(resolve => { started = resolve; });
  storageFetch.mockImplementation(() => {
    started();
    return new Promise<Response>(resolve => { finish = resolve; });
  });
  sign.mockResolvedValue({ url: 'https://delivery.test/stream' });
  const warming = HEAD(request('verified.mp4', true));
  await checking;
  expect(sign).toHaveBeenCalledTimes(1);
  expect(storageFetch).toHaveBeenCalledWith('https://delivery.test/stream', expect.objectContaining({
    headers: { range: 'bytes=0-0' }, cache: 'no-store', signal: expect.any(AbortSignal),
  }));
  const play = await GET(request('verified.mp4'));
  expect(play.headers.get('location')).toBe('https://delivery.test/stream');
  const cancel = jest.fn().mockResolvedValue(undefined);
  finish({ status: 206, headers: new Headers({ 'content-range': 'bytes 0-0/1000' }),
    body: { cancel } } as unknown as Response);
  expect((await warming).status).toBe(204);
  expect((await HEAD(request('verified.mp4', true))).status).toBe(204);
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(storageFetch).toHaveBeenCalledTimes(1);
  expect(sign).toHaveBeenCalledTimes(1);
});

it.each([[404, 404], [200, 502], [206, 502], [403, 502]])(
  'returns no signed URL when storage returns %i without a valid playback range', async (status, expected) => {
    sign.mockResolvedValue({ url: 'https://delivery.test/missing' });
    storageFetch.mockResolvedValue(new Response(null, { status }));
    const missing = await HEAD(request(`unplayable-${status}.mp4`, true));
    expect(missing.status).toBe(expected);
    expect(missing.headers.get('x-media-signed-download')).toBeNull();
  });

it('shares a missing compatibility check briefly and rechecks on explicit refresh', async () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  sign.mockResolvedValueOnce({ url: 'https://delivery.test/optional' });
  sign.mockResolvedValueOnce({ url: 'https://delivery.test/new-optional' });
  storageFetch.mockImplementation(async () => new Response(null, { status: 404 }));
  const file = 'optional-stream.mp4';

  expect((await HEAD(request(file, true))).status).toBe(404);
  jest.advanceTimersByTime(29_000);
  expect((await HEAD(request(file, true))).status).toBe(404);
  expect(storageFetch).toHaveBeenCalledTimes(1);

  jest.advanceTimersByTime(1_000);
  expect((await HEAD(request(file, true))).status).toBe(404);
  expect(storageFetch).toHaveBeenCalledTimes(2);

  storageFetch.mockResolvedValueOnce(new Response(null, {
    status: 206, headers: { 'content-range': 'bytes 0-0/1000' },
  }));
  const retry = request(file, true);
  retry.nextUrl.searchParams.set('refresh', '1');
  expect((await HEAD(retry)).status).toBe(204);
  expect(storageFetch).toHaveBeenCalledTimes(3);
  expect(sign).toHaveBeenCalledTimes(2);
});

it('rechecks a transient storage failure on the next warmup', async () => {
  sign.mockResolvedValue({ url: 'https://delivery.test/transient' });
  storageFetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
  storageFetch.mockResolvedValueOnce(new Response(null, {
    status: 206, headers: { 'content-range': 'bytes 0-0/1000' },
  }));
  const file = 'unavailable-briefly.mp4';
  expect((await HEAD(request(file, true))).status).toBe(502);
  expect((await HEAD(request(file, true))).status).toBe(204);
  expect(storageFetch).toHaveBeenCalledTimes(2);
});

it('keeps unauthorized requests away from signing and storage', async () => {
  jest.mocked(isSessionAuthorized).mockResolvedValue(false);
  expect((await HEAD(request('unauthorized.mp4', true))).status).toBe(401);
  expect(sign).not.toHaveBeenCalled();
  expect(storageFetch).not.toHaveBeenCalled();
});

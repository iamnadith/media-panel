import { NextRequest, NextResponse } from 'next/server';
import { isSessionAuthorized } from '@/auth/api';
import {
  DRIVE_STORAGE_BASE_URL,
  driveCreatePresignedDownload,
  driveKeyFromUrl,
  isUrlFromDrive,
} from '@/platforms/storage/drive-gateway';
import {
  isHlsManifestUrl,
  rewriteDriveHlsManifest,
} from '@/media/full-video-bridge';

export const runtime = 'nodejs';

const NO_STORE_HEADERS = {
  'cache-control': 'no-store, private',
  'x-content-type-options': 'nosniff',
};
const SIGNED_URL_TTL_MS = 5 * 60 * 60 * 1000;
// The player renews five minutes before expiry. Allow for transport and
// clock differences so that a renewal receives a fresh delivery URL.
const SIGNED_URL_REUSE_MARGIN_MS = 6 * 60 * 1000;
const MAX_SIGNED_DOWNLOADS = 512;
const PLAYBACK_RANGE_TIMEOUT_MS = 8_000;
const PLAYBACK_RANGE_REUSE_MS = 30_000;
type SignedDownload = {
  expiresAt: number
  value: Promise<{ url: string }>
  refreshing: boolean
  verifiedUntil?: number
  missingUntil?: number
  checkingRange?: Promise<number>
};
const signedDownloads = new Map<string, SignedDownload>();

const getSignedDownload = (key: string, downloadName?: string, refresh = false) => {
  const cacheKey = downloadName ? `${key}\u0000${downloadName}` : key;
  const cached = signedDownloads.get(cacheKey);
  if (cached && (refresh ? cached.refreshing :
    cached.expiresAt > Date.now() + SIGNED_URL_REUSE_MARGIN_MS)) {
    // Keep recently played files in the bounded cache during long sessions.
    signedDownloads.delete(cacheKey);
    signedDownloads.set(cacheKey, cached);
    return cached;
  }
  const value = driveCreatePresignedDownload(key, { downloadName });
  const signedDownload: SignedDownload = {
    value,
    expiresAt: Date.now() + SIGNED_URL_TTL_MS,
    refreshing: refresh,
  };
  signedDownloads.delete(cacheKey);
  signedDownloads.set(cacheKey, signedDownload);
  if (signedDownloads.size > MAX_SIGNED_DOWNLOADS) {
    const oldest = signedDownloads.keys().next();
    if (!oldest.done) { signedDownloads.delete(oldest.value); }
  }
  // Concurrent retry requests can share one new signature. A later retry
  // still starts a new signing request even if the previous URL is cached.
  void value.then(() => {
    signedDownload.refreshing = false;
  }, () => {
    if (signedDownloads.get(cacheKey)?.value === value) {
      signedDownloads.delete(cacheKey);
    }
  });
  return signedDownload;
};

const verifyPlaybackRange = (download: SignedDownload, url: string): Promise<number> => {
  if ((download.verifiedUntil ?? 0) > Date.now()) { return Promise.resolve(206); }
  if ((download.missingUntil ?? 0) > Date.now()) { return Promise.resolve(404); }
  // Verify the same signed GET the browser will use. Some Drive proxies
  // reject object HEAD requests, which otherwise trigger a storage list.
  download.checkingRange ??= (async () => {
    const response = await fetch(url, {
      headers: { range: 'bytes=0-0' },
      cache: 'no-store',
      signal: AbortSignal.timeout(PLAYBACK_RANGE_TIMEOUT_MS),
    });
    // Cancel immediately, including if the upstream ignored the range.
    void response.body?.cancel().catch(() => undefined);
    if (response.status === 206 &&
      /^bytes 0-0\/[1-9]\d*$/.test(response.headers.get('content-range') ?? '')) {
      download.verifiedUntil = Date.now() + PLAYBACK_RANGE_REUSE_MS;
      return 206;
    }
    // Many originals do not need a compatibility copy. Share a recent miss
    // on this signature without treating proxy failures as a missing file.
    if (response.status === 404) {
      download.missingUntil = Date.now() + PLAYBACK_RANGE_REUSE_MS;
      return 404;
    }
    return 502;
  })().finally(() => { download.checkingRange = undefined; });
  return download.checkingRange;
};

const requestedDownloadName = (request: NextRequest) => {
  if (request.nextUrl.searchParams.get('download') !== '1') {
    return undefined;
  }
  const value = request.nextUrl.searchParams.get('filename')
    ?.replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/]/g, '-')
    .trim();
  return value ? value.slice(0, 220) : undefined;
};

const requestUrl = (request: NextRequest) => {
  const raw = request.nextUrl.searchParams.get('url');
  if (!raw) { return undefined; }
  try {
    return new URL(raw, DRIVE_STORAGE_BASE_URL || request.nextUrl.origin);
  } catch { return undefined; }
};

export async function GET(request: NextRequest) {
  if (!await isSessionAuthorized('view')) {
    return NextResponse.json({ error: 'Unauthorized media request' }, {
      status: 401,
      headers: NO_STORE_HEADERS,
    });
  }

  const sourceUrl = requestUrl(request);
  if (!sourceUrl || !isUrlFromDrive(sourceUrl.toString())) {
    return NextResponse.json({ error: 'Invalid Drive media URL' }, {
      status: 400,
      headers: NO_STORE_HEADERS,
    });
  }

  try {
    const key = driveKeyFromUrl(sourceUrl.toString());
    const signed = await getSignedDownload(
      key,
      requestedDownloadName(request),
      request.nextUrl.searchParams.has('refresh'),
    ).value;
    if (!isHlsManifestUrl(sourceUrl.toString())) {
      return NextResponse.redirect(signed.url, {
        status: 302,
        headers: NO_STORE_HEADERS,
      });
    }

    const upstream = await fetch(signed.url, { cache: 'no-store' });
    if (!upstream.ok) {
      return NextResponse.json({ error: 'Drive media manifest unavailable' }, {
        status: upstream.status === 404 ? 404 : 502,
        headers: NO_STORE_HEADERS,
      });
    }
    const manifest = await upstream.text();
    return new NextResponse(
      rewriteDriveHlsManifest(manifest, sourceUrl.toString()),
      {
        status: 200,
        headers: {
          ...NO_STORE_HEADERS,
          'content-type': 'application/vnd.apple.mpegurl; charset=utf-8',
        },
      },
    );
  } catch (error) {
    console.error('Unable to proxy Drive full-video media', error);
    return NextResponse.json({ error: 'Unable to load Drive media' }, {
      status: 502,
      headers: NO_STORE_HEADERS,
    });
  }
}

// Warm the signed URL without transferring video bytes. GET still performs
// authorization on every playback request before returning the redirect.
export async function HEAD(request: NextRequest) {
  if (!await isSessionAuthorized('view')) {
    return new NextResponse(null, { status: 401, headers: NO_STORE_HEADERS });
  }
  const sourceUrl = requestUrl(request);
  if (!sourceUrl || !isUrlFromDrive(sourceUrl.toString())) {
    return new NextResponse(null, { status: 400, headers: NO_STORE_HEADERS });
  }
  try {
    const key = driveKeyFromUrl(sourceUrl.toString());
    const signedDownload = getSignedDownload(
      key,
      requestedDownloadName(request),
      request.nextUrl.searchParams.has('refresh'),
    );
    const signed = await signedDownload.value;
    if (request.nextUrl.searchParams.get('verify') === '1') {
      const status = await verifyPlaybackRange(signedDownload, signed.url);
      if (status !== 206) {
        return new NextResponse(null, { status, headers: NO_STORE_HEADERS });
      }
    }
    return new NextResponse(null, {
      status: 204,
      headers: {
        ...NO_STORE_HEADERS,
        // The browser can use this already-authorized, short-lived URL for
        // the first media request, eliminating a second panel redirect.
        'x-media-signed-download': signed.url,
        'x-media-signed-download-expires-at': `${signedDownload.expiresAt}`,
      },
    });
  } catch (error) {
    console.error('Unable to warm Drive full-video media', error);
    return new NextResponse(null, { status: 502, headers: NO_STORE_HEADERS });
  }
}

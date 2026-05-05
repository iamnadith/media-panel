import { neon } from '@neondatabase/serverless';

type ScheduledController = {
  cron: string
  scheduledTime: number
};

type ExecutionContext = {
  waitUntil: (promise: Promise<unknown>) => void
};

type R2ObjectLike = {
  key: string
  uploaded?: Date
};

type MediaRow = {
  id: string
  url: string
  extension: string
  poster_url: string | null
  preview_url: string | null
  transcode_status: string | null
};

type ClaimJobRow = {
  id: string
  url: string
  extension: string
};

export interface Env {
  POSTGRES_URL: string
  R2_PUBLIC_BASE_URL: string
  R2_ACCOUNT_ID: string
  R2_BUCKET: string
  R2_ACCESS_KEY_ID: string
  R2_SECRET_ACCESS_KEY: string
  ORCHESTRATOR_SHARED_SECRET?: string
  PROCESSOR_SHARED_SECRET?: string
  REGISTER_BATCH_SIZE?: string
  MAX_REGISTER_PASSES?: string
  STALE_PROCESSING_MINUTES?: string
}

const MEDIA_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'mp4',
  'mov',
  'webm',
  'mkv',
]);
const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'webm', 'mkv']);
const GENERATED_MEDIA_SUFFIX_REGEX =
  /-(sm|md|lg|poster|preview|stream|subtitles(?:\.[a-z0-9_-]+)?)$/i;

const R2_SERVICE = 's3';
const R2_REGION = 'auto';
const R2_ALGORITHM = 'AWS4-HMAC-SHA256';
const encoder = new TextEncoder();

const getNumber = (
  value: string | undefined,
  fallback: number,
  { min = 0, max = Number.MAX_SAFE_INTEGER } = {},
) => {
  const parsed = parseInt(value || '', 10);
  if (!Number.isFinite(parsed)) { return fallback; }
  return Math.min(Math.max(parsed, min), max);
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
    },
  });

const isAuthorized = (
  request: Request,
  secret: string | undefined,
) => {
  if (!secret) { return true; }
  const authorization = request.headers.get('authorization') || '';
  const [scheme, token] = authorization.split(/\s+/, 2);
  return scheme?.toLowerCase() === 'bearer' && token === secret;
};

const deriveTitleFromFileName = (fileName?: string) =>
  fileName
    ?.replace(/\.[^/.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const getFileParts = (key: string) => {
  const normalized = key.split('?')[0] || '';
  const fileName = normalized.split('/').pop() || normalized;
  const lastDot = fileName.lastIndexOf('.');
  const fileNameBase = lastDot >= 0
    ? fileName.slice(0, lastDot)
    : fileName;
  const extension = lastDot >= 0
    ? fileName.slice(lastDot + 1).toLowerCase()
    : '';
  return {
    fileName,
    fileNameBase,
    extension,
  };
};

const urlForKey = (env: Env, key: string) =>
  `${env.R2_PUBLIC_BASE_URL.replace(/\/+$/, '')}/${key}`;

const sqlForEnv = (env: Env) => neon(env.POSTGRES_URL);

const stableMediaIdForUrl = async (url: string) => {
  const hashBuffer = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(decodeURIComponent(url).split('?')[0]),
  );
  const hashHex = Array.from(new Uint8Array(hashBuffer))
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
  return (
    BigInt(`0x${hashHex.slice(0, 16)}`) % BigInt('1000000000000')
  ).toString().padStart(12, '0');
};

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes)
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');

const toArrayBuffer = (bytes: Uint8Array) =>
  bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;

const sha256Hex = async (input: string | Uint8Array | ArrayBuffer) => {
  const bytes =
    typeof input === 'string'
      ? encoder.encode(input)
      : input instanceof ArrayBuffer
        ? new Uint8Array(input)
        : input;
  return toHex(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', toArrayBuffer(bytes)),
    ),
  );
};

const hmacSha256 = async (
  key: string | Uint8Array,
  message: string,
) => {
  const keyBytes = typeof key === 'string' ? encoder.encode(key) : key;
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(keyBytes),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(
    await crypto.subtle.sign(
      'HMAC',
      cryptoKey,
      toArrayBuffer(encoder.encode(message)),
    ),
  );
};

const amzDateNow = () => {
  const iso = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
};

const encodeR2PathSegment = (value: string) =>
  encodeURIComponent(value).replace(/[!'()*]/g, ch =>
    `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);

const canonicalUriForKey = (key = '') =>
  `/${key.split('/').map(encodeR2PathSegment).join('/')}`;

const canonicalQueryString = (params: URLSearchParams) =>
  Array.from(params.entries())
    .sort(([aKey, aVal], [bKey, bVal]) =>
      aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey))
    .map(([key, value]) =>
      `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');

const r2Host = (env: Env) => `${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;

const authorizeR2Request = async (
  env: Env,
  method: string,
  key: string,
  query: URLSearchParams,
  bodyHash: string,
  extraHeaders: Record<string, string> = {},
) => {
  const { amzDate, dateStamp } = amzDateNow();
  const host = r2Host(env);
  const canonicalHeadersObject: Record<string, string> = {
    host,
    'x-amz-content-sha256': bodyHash,
    'x-amz-date': amzDate,
    ...Object.fromEntries(
      Object.entries(extraHeaders).map(([header, value]) => [
        header.toLowerCase(),
        value.trim(),
      ]),
    ),
  };
  const sortedHeaderKeys = Object.keys(canonicalHeadersObject).sort();
  const canonicalHeaders = sortedHeaderKeys
    .map(header => `${header}:${canonicalHeadersObject[header]}\n`)
    .join('');
  const signedHeaders = sortedHeaderKeys.join(';');
  const credentialScope =
    `${dateStamp}/${R2_REGION}/${R2_SERVICE}/aws4_request`;
  const canonicalRequest = [
    method.toUpperCase(),
    canonicalUriForKey(key),
    canonicalQueryString(query),
    canonicalHeaders,
    signedHeaders,
    bodyHash,
  ].join('\n');
  const stringToSign = [
    R2_ALGORITHM,
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = await hmacSha256(`AWS4${env.R2_SECRET_ACCESS_KEY}`, dateStamp);
  const kRegion = await hmacSha256(kDate, R2_REGION);
  const kService = await hmacSha256(kRegion, R2_SERVICE);
  const kSigning = await hmacSha256(kService, 'aws4_request');
  const signature = toHex(await hmacSha256(kSigning, stringToSign));

  return {
    host,
    headers: {
      ...extraHeaders,
      Authorization: [
        `${R2_ALGORITHM} Credential=${env.R2_ACCESS_KEY_ID}/${credentialScope}`,
        `SignedHeaders=${signedHeaders}`,
        `Signature=${signature}`,
      ].join(', '),
      'x-amz-content-sha256': bodyHash,
      'x-amz-date': amzDate,
    },
  };
};

const decodeXmlEntities = (value: string) =>
  value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, '\'')
    .replace(/&amp;/g, '&');

const r2Request = async (
  env: Env,
  method: string,
  key = '',
  {
    query = new URLSearchParams(),
    body,
    headers = {},
  }: {
    query?: URLSearchParams
    body?: BodyInit | null
    headers?: Record<string, string>
  } = {},
) => {
  const bodyHash = body == null
    ? await sha256Hex('')
    : body instanceof ArrayBuffer
      ? await sha256Hex(body)
      : body instanceof Uint8Array
        ? await sha256Hex(body)
        : await sha256Hex(await new Response(body).arrayBuffer());
  const { host, headers: signedHeaders } = await authorizeR2Request(
    env,
    method,
    key,
    query,
    bodyHash,
    headers,
  );
  const queryString = canonicalQueryString(query);
  const url =
    `https://${host}/${env.R2_BUCKET}${canonicalUriForKey(key)}` +
    (queryString ? `?${queryString}` : '');
  const response = await fetch(url, {
    method,
    headers: signedHeaders,
    body,
  });
  if (!response.ok) {
    throw new Error(
      `R2 request failed (${response.status} ${response.statusText})`,
    );
  }
  return response;
};

const listAllObjects = async (env: Env) => {
  const objects: R2ObjectLike[] = [];
  let continuationToken: string | undefined;

  while (true) {
    const query = new URLSearchParams({
      'list-type': '2',
      'max-keys': '1000',
    });
    if (continuationToken) {
      query.set('continuation-token', continuationToken);
    }

    const response = await r2Request(env, 'GET', '', { query });
    const xml = await response.text();

    const contents = Array.from(
      xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g),
    );
    contents.forEach(match => {
      const content = match[1] || '';
      const keyMatch = content.match(/<Key>([\s\S]*?)<\/Key>/);
      if (!keyMatch?.[1]) { return; }
      const lastModifiedMatch =
        content.match(/<LastModified>([\s\S]*?)<\/LastModified>/);
      objects.push({
        key: decodeXmlEntities(keyMatch[1]),
        uploaded: lastModifiedMatch?.[1]
          ? new Date(lastModifiedMatch[1])
          : undefined,
      });
    });

    const isTruncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
    const nextTokenMatch =
      xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/);
    continuationToken = nextTokenMatch?.[1]
      ? decodeXmlEntities(nextTokenMatch[1])
      : undefined;
    if (!isTruncated || !continuationToken) {
      break;
    }
  }

  return objects;
};

const putObject = async (
  env: Env,
  key: string,
  value: ArrayBuffer,
  contentType: string,
) => {
  await r2Request(env, 'PUT', key, {
    body: value,
    headers: {
      'content-type': contentType,
    },
  });
};

const getMediaRows = async (env: Env) => {
  const sql = sqlForEnv(env);
  return (await sql`
    SELECT id, url, extension, poster_url, preview_url, transcode_status
    FROM media
  `) as unknown as MediaRow[];
};

const countPendingVideos = async (env: Env) => {
  const sql = sqlForEnv(env);
  const rows = (await sql`
    SELECT COUNT(*)::int AS count
    FROM media
    WHERE transcode_status='pending'
  `) as unknown as { count: number }[];
  return rows[0]?.count ?? 0;
};

const retryStaleProcessing = async (env: Env) => {
  const sql = sqlForEnv(env);
  const minutes = getNumber(env.STALE_PROCESSING_MINUTES, 15, {
    min: 1,
    max: 24 * 60,
  });
  await sql`
    UPDATE media
    SET
      transcode_status='pending',
      transcode_error='Retrying stale processing job',
      updated_at=now()
    WHERE transcode_status='processing'
      AND updated_at < now() - (${String(minutes)} || ' minutes')::interval
  `;
};

const upsertMediaRow = async (
  env: Env,
  {
    id,
    url,
    extension,
    mediaType,
    title,
    transcodeStatus,
    transcodeError,
    aspectRatio,
    takenAt,
    takenAtNaive,
  }: {
    id: string
    url: string
    extension: string
    mediaType: 'photo' | 'video'
    title?: string
    transcodeStatus?: string
    transcodeError?: string
    aspectRatio?: number
    takenAt: string
    takenAtNaive: string
  },
) => {
  const sql = sqlForEnv(env);
  await sql`
    INSERT INTO media (
      id,
      url,
      extension,
      media_type,
      title,
      tags,
      transcode_status,
      transcode_error,
      aspect_ratio,
      exclude_from_feeds,
      hidden,
      taken_at,
      taken_at_naive
    ) VALUES (
      ${id},
      ${url},
      ${extension},
      ${mediaType},
      ${title},
      ${[]},
      ${transcodeStatus ?? null},
      ${transcodeError ?? null},
      ${aspectRatio ?? (mediaType === 'video' ? 16 / 9 : 1.5)},
      ${false},
      ${false},
      ${takenAt},
      ${takenAtNaive}
    )
    ON CONFLICT (url) DO UPDATE SET
      extension=EXCLUDED.extension,
      media_type=EXCLUDED.media_type,
      title=COALESCE(NULLIF(media.title, ''), EXCLUDED.title),
      transcode_status=EXCLUDED.transcode_status,
      transcode_error=EXCLUDED.transcode_error,
      aspect_ratio=EXCLUDED.aspect_ratio,
      updated_at=now()
  `;
};

const scanAndRegister = async (env: Env) => {
  await retryStaleProcessing(env);

  const registerBatchSize = getNumber(env.REGISTER_BATCH_SIZE, 5, {
    min: 1,
    max: 20,
  });
  const maxRegisterPasses = getNumber(env.MAX_REGISTER_PASSES, 3, {
    min: 1,
    max: 20,
  });

  let registered = 0;
  let registrationRemaining = 0;
  let passes = 0;

  for (let pass = 0; pass < maxRegisterPasses; pass += 1) {
    const [objects, rows] = await Promise.all([
      listAllObjects(env),
      getMediaRows(env),
    ]);

    const knownUrls = new Set<string>();
    const knownBases = new Set<string>();
    rows.forEach(row => {
      knownUrls.add(row.url);
      if (row.poster_url) { knownUrls.add(row.poster_url); }
      if (row.preview_url) { knownUrls.add(row.preview_url); }
      const base = getFileParts(row.url).fileNameBase;
      if (base) { knownBases.add(base.toLowerCase()); }
    });

    const pending = objects.filter(object => {
      const { fileNameBase, extension } = getFileParts(object.key);
      if (!MEDIA_EXTENSIONS.has(extension)) { return false; }
      if (GENERATED_MEDIA_SUFFIX_REGEX.test(fileNameBase)) { return false; }
      const objectUrl = urlForKey(env, object.key);
      if (knownUrls.has(objectUrl)) { return false; }
      if (knownBases.has(fileNameBase.toLowerCase())) { return false; }
      return true;
    });

    registrationRemaining = pending.length;
    passes += 1;
    if (pending.length === 0) { break; }

    const batch = pending.slice(0, registerBatchSize);
    for (const object of batch) {
      const { fileName, fileNameBase, extension } = getFileParts(object.key);
      const objectUrl = urlForKey(env, object.key);
      const mediaType = VIDEO_EXTENSIONS.has(extension) ? 'video' : 'photo';
      const uploadedAt = object.uploaded?.toISOString() || new Date().toISOString();
      await upsertMediaRow(env, {
        id: await stableMediaIdForUrl(objectUrl),
        url: objectUrl,
        extension,
        mediaType,
        title: deriveTitleFromFileName(fileName),
        transcodeStatus: mediaType === 'video' ? 'pending' : undefined,
        transcodeError: mediaType === 'video'
          ? 'Queued for background processing'
          : undefined,
        aspectRatio: mediaType === 'video' ? 16 / 9 : 1.5,
        takenAt: uploadedAt,
        takenAtNaive: uploadedAt,
      });
      knownUrls.add(objectUrl);
      knownBases.add(fileNameBase.toLowerCase());
      registered += 1;
    }

    registrationRemaining = Math.max(pending.length - batch.length, 0);
    if (batch.length === 0) { break; }
  }

  return {
    registered,
    registrationPasses: passes,
    registrationRemaining,
    pendingVideos: await countPendingVideos(env),
  };
};

const claimVideoJobs = async (env: Env, limit: number) => {
  const sql = sqlForEnv(env);
  const rows = (await sql`
    WITH cte AS (
      SELECT id
      FROM media
      WHERE transcode_status='pending'
        AND media_type='video'
      ORDER BY created_at DESC
      LIMIT ${limit}
    )
    UPDATE media p
    SET transcode_status='processing', updated_at=now()
    WHERE p.id IN (SELECT id FROM cte)
    RETURNING p.id, p.url, p.extension
  `) as unknown as ClaimJobRow[];

  return rows.map(row => ({
    photoId: row.id,
    sourceUrl: row.url,
    fileNameBase: getFileParts(row.url).fileNameBase,
    extension: row.extension,
  }));
};

const completeVideoJob = async (
  env: Env,
  formData: FormData,
) => {
  const photoId = formData.get('photoId')?.toString().trim();
  const fileNameBase = formData.get('fileNameBase')?.toString().trim();
  if (!photoId || !fileNameBase) {
    return json(400, { error: 'photoId and fileNameBase are required' });
  }

  const metadataRaw = formData.get('metadata')?.toString();
  const metadata = metadataRaw
    ? JSON.parse(metadataRaw) as {
      durationSeconds?: number
      frameRate?: number
      mediaWidth?: number
      mediaHeight?: number
    }
    : {};
  const poster = formData.get('poster');
  const preview = formData.get('preview');

  let posterUrl: string | undefined;
  let previewUrl: string | undefined;

  if (poster instanceof File) {
    const key = `${fileNameBase}-poster.jpg`;
    await putObject(
      env,
      key,
      await poster.arrayBuffer(),
      poster.type || 'image/jpeg',
    );
    posterUrl = urlForKey(env, key);
  }

  if (preview instanceof File) {
    const extension = getFileParts(preview.name).extension || 'mp4';
    const key = `${fileNameBase}-preview.${extension}`;
    await putObject(
      env,
      key,
      await preview.arrayBuffer(),
      preview.type || 'video/mp4',
    );
    previewUrl = urlForKey(env, key);
  }

  const sql = sqlForEnv(env);
  await sql`
    UPDATE media
    SET
      poster_url=${posterUrl ?? null},
      preview_url=${previewUrl ?? null},
      duration_seconds=${metadata.durationSeconds ?? null},
      frame_rate=${metadata.frameRate ?? null},
      media_width=${metadata.mediaWidth ?? null},
      media_height=${metadata.mediaHeight ?? null},
      aspect_ratio=${(
        metadata.mediaWidth &&
        metadata.mediaHeight
      ) ? metadata.mediaWidth / metadata.mediaHeight : 16 / 9},
      transcode_status='ready',
      transcode_error=NULL,
      updated_at=now()
    WHERE id=${photoId}
  `;

  return json(200, {
    success: true,
    posterUrl,
    previewUrl,
  });
};

const failVideoJob = async (
  env: Env,
  body: { photoId?: string, transcodeError?: string },
) => {
  const photoId = body.photoId?.trim();
  if (!photoId) {
    return json(400, { error: 'photoId is required' });
  }

  const sql = sqlForEnv(env);
  await sql`
    UPDATE media
    SET
      transcode_status='failed',
      transcode_error=${body.transcodeError || 'Background processing failed'},
      updated_at=now()
    WHERE id=${photoId}
  `;

  return json(200, { success: true });
};

const status = async (env: Env) => {
  const sql = sqlForEnv(env);
  const rows = (await sql`
    SELECT transcode_status, COUNT(*)::int AS count
    FROM media
    WHERE transcode_status IN ('pending', 'processing', 'failed')
    GROUP BY transcode_status
  `) as unknown as {
    transcode_status: string | null
    count: number
  }[];
  return rows.reduce<Record<string, number>>((acc, row) => {
    acc[row.transcode_status || 'unknown'] = row.count;
    return acc;
  }, {});
};

export default {
  async scheduled(
    _controller: ScheduledController,
    env: Env,
    ctx: ExecutionContext,
  ) {
    ctx.waitUntil(scanAndRegister(env));
  },

  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);

    if (url.pathname === '/health') {
      return json(200, { ok: true });
    }

    if (url.pathname === '/status') {
      if (!isAuthorized(request, env.ORCHESTRATOR_SHARED_SECRET)) {
        return json(401, { error: 'Unauthorized' });
      }
      return json(200, await status(env));
    }

    if (url.pathname === '/run' || url.pathname === '/scan') {
      if (!isAuthorized(request, env.ORCHESTRATOR_SHARED_SECRET)) {
        return json(401, { error: 'Unauthorized' });
      }
      try {
        return json(200, await scanAndRegister(env));
      } catch (error: any) {
        return json(500, { error: error?.message || 'Scan failed' });
      }
    }

    if (url.pathname === '/jobs/claim') {
      if (!isAuthorized(request, env.PROCESSOR_SHARED_SECRET)) {
        return json(401, { error: 'Unauthorized' });
      }
      const rawLimit = parseInt(url.searchParams.get('limit') || '1', 10);
      const limit = Number.isFinite(rawLimit)
        ? Math.min(Math.max(rawLimit, 1), 3)
        : 1;
      try {
        const jobs = await claimVideoJobs(env, limit);
        return json(200, {
          claimed: jobs.length,
          pendingVideos: await countPendingVideos(env),
          jobs,
        });
      } catch (error: any) {
        return json(500, { error: error?.message || 'Claim failed' });
      }
    }

    if (url.pathname === '/jobs/complete' && request.method === 'POST') {
      if (!isAuthorized(request, env.PROCESSOR_SHARED_SECRET)) {
        return json(401, { error: 'Unauthorized' });
      }
      try {
        const formData = await request.formData();
        return await completeVideoJob(env, formData);
      } catch (error: any) {
        return json(500, { error: error?.message || 'Complete failed' });
      }
    }

    if (url.pathname === '/jobs/fail' && request.method === 'POST') {
      if (!isAuthorized(request, env.PROCESSOR_SHARED_SECRET)) {
        return json(401, { error: 'Unauthorized' });
      }
      try {
        const body = await request.json().catch(() => ({})) as {
          photoId?: string
          transcodeError?: string
        };
        return await failVideoJob(env, body);
      } catch (error: any) {
        return json(500, { error: error?.message || 'Fail failed' });
      }
    }

    return json(404, { error: 'Not found' });
  },
};

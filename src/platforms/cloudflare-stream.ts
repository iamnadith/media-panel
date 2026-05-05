const CLOUDFLARE_STREAM_ACCOUNT_ID =
  process.env.CLOUDFLARE_STREAM_ACCOUNT_ID ?? '';
const CLOUDFLARE_STREAM_API_TOKEN =
  process.env.CLOUDFLARE_STREAM_API_TOKEN ?? '';
const CLOUDFLARE_STREAM_API_BASE =
  CLOUDFLARE_STREAM_ACCOUNT_ID
    ? `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_STREAM_ACCOUNT_ID}/stream`
    : undefined;

type CloudflareApiEnvelope<T> = {
  success?: boolean
  errors?: { code?: number, message?: string }[]
  result?: T
};

export type StreamVideoDetails = {
  uid: string
  readyToStream?: boolean
  duration?: number
  size?: number
  thumbnail?: string
  thumbnailTimestampPct?: number
  input?: {
    width?: number
    height?: number
  }
  playback?: {
    hls?: string
    dash?: string
  }
  preview?: string
  status?: {
    state?: string
    pctComplete?: string
    errorReasonCode?: string
    errorReasonText?: string
  }
  meta?: Record<string, unknown>
};

type StreamDownloadDetails = {
  default?: {
    status?: 'ready' | 'inprogress' | 'error'
    percentComplete?: number
    url?: string
  }
  audio?: {
    status?: 'ready' | 'inprogress' | 'error'
    percentComplete?: number
    url?: string
  }
};

const assertCloudflareStreamConfigured = () => {
  if (!CLOUDFLARE_STREAM_API_BASE || !CLOUDFLARE_STREAM_API_TOKEN) {
    throw new Error('Cloudflare Stream is not configured');
  }
};

const getErrorMessage = (errors?: { message?: string }[]) =>
  errors?.map(({ message }) => message).filter(Boolean).join('; ');

const streamRequest = async <T>(
  pathname: string,
  init?: RequestInit,
): Promise<T> => {
  assertCloudflareStreamConfigured();
  const response = await fetch(`${CLOUDFLARE_STREAM_API_BASE}${pathname}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${CLOUDFLARE_STREAM_API_TOKEN}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const data = await response.json() as CloudflareApiEnvelope<T>;
  if (!response.ok || data.success === false || !data.result) {
    throw new Error(
      getErrorMessage(data.errors) ||
      `Cloudflare Stream request failed (${response.status})`,
    );
  }
  return data.result;
};

export const isCloudflareStreamConfigured = () =>
  Boolean(CLOUDFLARE_STREAM_API_BASE && CLOUDFLARE_STREAM_API_TOKEN);

export const createStreamVideoFromUrl = ({
  url,
  name,
  creator,
  meta,
}: {
  url: string
  name?: string
  creator?: string
  meta?: Record<string, unknown>
}) =>
  streamRequest<StreamVideoDetails>('/copy', {
    method: 'POST',
    body: JSON.stringify({
      url,
      name,
      creator,
      meta,
    }),
  });

export const getStreamVideoDetails = (uid: string) =>
  streamRequest<StreamVideoDetails>(`/${uid}`, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
    },
  });

export const deleteStreamVideo = async (uid: string) => {
  assertCloudflareStreamConfigured();
  const response = await fetch(`${CLOUDFLARE_STREAM_API_BASE}/${uid}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${CLOUDFLARE_STREAM_API_TOKEN}`,
    },
  });
  if (!response.ok) {
    throw new Error(`Failed to delete Cloudflare Stream video (${response.status})`);
  }
};

export const createStreamClip = ({
  clippedFromVideoUID,
  startTimeSeconds,
  endTimeSeconds,
  name,
  meta,
}: {
  clippedFromVideoUID: string
  startTimeSeconds: number
  endTimeSeconds: number
  name?: string
  meta?: Record<string, unknown>
}) =>
  streamRequest<StreamVideoDetails>('/clip', {
    method: 'POST',
    body: JSON.stringify({
      clippedFromVideoUID,
      startTimeSeconds,
      endTimeSeconds,
      name,
      meta,
    }),
  });

export const createStreamDownloads = (uid: string) =>
  streamRequest<StreamDownloadDetails>(`/${uid}/downloads`, {
    method: 'POST',
    body: JSON.stringify({}),
  });

export const getStreamDownloads = (uid: string) =>
  streamRequest<StreamDownloadDetails>(`/${uid}/downloads`, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
    },
  });

export const getStreamThumbnailUrl = (
  thumbnailUrl: string,
  options?: {
    timeSeconds?: number
    height?: number
    width?: number
    fit?: 'crop' | 'clip' | 'scale' | 'fill'
  },
) => {
  const url = new URL(thumbnailUrl);
  if (typeof options?.timeSeconds === 'number' && options.timeSeconds >= 0) {
    url.searchParams.set('time', `${Math.floor(options.timeSeconds)}s`);
  }
  if (typeof options?.height === 'number' && options.height > 0) {
    url.searchParams.set('height', `${Math.floor(options.height)}`);
  }
  if (typeof options?.width === 'number' && options.width > 0) {
    url.searchParams.set('width', `${Math.floor(options.width)}`);
  }
  if (options?.fit) {
    url.searchParams.set('fit', options.fit);
  }
  return url.toString();
};

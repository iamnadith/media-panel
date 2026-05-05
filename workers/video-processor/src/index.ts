import os from 'node:os';
import path from 'node:path';
import { promises as fs, existsSync } from 'node:fs';
import ffmpeg from 'fluent-ffmpeg';
import ffmpegStatic from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';

const ORCHESTRATOR_BASE_URL = process.env.ORCHESTRATOR_BASE_URL ?? '';
const PROCESSOR_SHARED_SECRET = process.env.PROCESSOR_SHARED_SECRET ?? '';
const POLL_INTERVAL_MS = parseInt(process.env.POLL_INTERVAL_MS || '15000', 10);
const IDLE_INTERVAL_MS = parseInt(process.env.IDLE_INTERVAL_MS || '30000', 10);
const CLAIM_LIMIT = parseInt(process.env.CLAIM_LIMIT || '1', 10);

const PREVIEW_DURATION_SECONDS = 10;
const PREVIEW_MAX_DURATION_RATIO = 0.3;
const PREVIEW_MAX_WIDTH = 720;

type VideoJob = {
  photoId: string
  sourceUrl: string
  fileNameBase: string
  extension: string
};

type ClaimResponse = {
  jobs?: VideoJob[]
};

type VideoMetadata = {
  durationSeconds?: number
  frameRate?: number
  mediaWidth?: number
  mediaHeight?: number
};

const ffmpegPath = typeof ffmpegStatic === 'string'
  ? ffmpegStatic
  : null;

if (ffmpegPath && existsSync(ffmpegPath)) {
  ffmpeg.setFfmpegPath(ffmpegPath);
}
const ffprobePath = typeof ffprobeStatic === 'string'
  ? ffprobeStatic
  : ffprobeStatic.path;
if (ffprobePath && existsSync(ffprobePath)) {
  ffmpeg.setFfprobePath(ffprobePath);
}

const sleep = (ms: number) =>
  new Promise(resolve => setTimeout(resolve, ms));

const normalizeBaseUrl = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error('Missing ORCHESTRATOR_BASE_URL in video processor env');
  }

  try {
    const url = new URL(trimmed);
    url.pathname = url.pathname.replace(/\/+$/, '');
    url.search = '';
    url.hash = '';
    return url.toString().replace(/\/+$/, '');
  } catch {
    throw new Error(
      `Invalid ORCHESTRATOR_BASE_URL: "${trimmed}". ` +
      'Expected a full URL like https://your-worker.workers.dev',
    );
  }
};

const ORCHESTRATOR_BASE_URL_NORMALIZED = normalizeBaseUrl(ORCHESTRATOR_BASE_URL);

const toArrayBuffer = (buffer: Buffer) =>
  buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  ) as ArrayBuffer;

const orchestratorRequest = async (
  pathname: string,
  init?: RequestInit,
) => {
  const response = await fetch(`${ORCHESTRATOR_BASE_URL_NORMALIZED}${pathname}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${PROCESSOR_SHARED_SECRET}`,
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `Orchestrator request failed: ${pathname}`);
  }
  return response;
};

const claimJobs = async () =>
  orchestratorRequest(`/jobs/claim?limit=${CLAIM_LIMIT}`)
    .then(res => res.json() as Promise<ClaimResponse>)
    .then(data => data.jobs ?? []);

const getPreviewWindow = (durationSeconds?: number) => {
  const safeDuration = (
    typeof durationSeconds === 'number' &&
    Number.isFinite(durationSeconds) &&
    durationSeconds > 0
  ) ? durationSeconds : 0;
  const desiredStart = 60;
  const desiredEnd = 300;
  const windowStart = safeDuration >= desiredStart
    ? desiredStart
    : Math.max(safeDuration * 0.5, 0);
  const windowEnd = safeDuration >= desiredEnd
    ? desiredEnd
    : Math.max(windowStart, safeDuration);
  const midpoint = Math.max(
    windowStart + (windowEnd - windowStart) / 2,
    0,
  );
  const previewDuration = safeDuration > 0
    ? Math.min(
      PREVIEW_DURATION_SECONDS,
      Math.max(1, safeDuration * PREVIEW_MAX_DURATION_RATIO),
    )
    : PREVIEW_DURATION_SECONDS;
  const previewSeek = Math.min(
    Math.max(midpoint - previewDuration / 2, 0),
    Math.max(safeDuration - previewDuration, 0),
  );

  return {
    midpoint,
    previewSeek,
    previewDuration,
  };
};

const probeVideo = async (inputPath: string): Promise<VideoMetadata> =>
  new Promise((resolve, reject) => {
    ffmpeg(inputPath).ffprobe((error, data) => {
      if (error) {
        reject(error);
        return;
      }
      const videoStream = data.streams?.find(stream => stream.codec_type === 'video');
      const parseMaybeNumber = (v: unknown): number | undefined => {
        if (typeof v === 'number') { return Number.isFinite(v) ? v : undefined; }
        if (typeof v === 'string') {
          const n = parseFloat(v);
          return Number.isFinite(n) ? n : undefined;
        }
        return undefined;
      };
      const durationSeconds =
        parseMaybeNumber((videoStream as any)?.duration) ??
        parseMaybeNumber((data as any)?.format?.duration);
      const frameRateRaw = videoStream?.avg_frame_rate;
      let frameRate: number | undefined;
      if (frameRateRaw && frameRateRaw !== '0/0') {
        const [numerator, denominator] = frameRateRaw.split('/');
        const numeratorNumber = Number(numerator);
        const denominatorNumber = Number(denominator);
        frameRate = denominatorNumber !== 0
          ? numeratorNumber / denominatorNumber
          : undefined;
      }
      resolve({
        durationSeconds,
        frameRate,
        mediaWidth: videoStream?.width,
        mediaHeight: videoStream?.height,
      });
    });
  });

const generateDerivatives = async (
  inputPath: string,
  fileNameBase: string,
  durationSeconds?: number,
) => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'processor-'));
  const posterPath = path.join(tempDir, `${fileNameBase}-poster.jpg`);
  const previewPath = path.join(tempDir, `${fileNameBase}-preview.mp4`);
  const {
    midpoint,
    previewSeek,
    previewDuration,
  } = getPreviewWindow(durationSeconds);

  await new Promise<void>((resolve, reject) => {
    ffmpeg(inputPath)
      .seekInput(midpoint)
      .frames(1)
      .outputOptions(['-qscale:v 2'])
      .output(posterPath)
      .on('end', () => resolve())
      .on('error', reject)
      .run();
  });

  await new Promise<void>((resolve, reject) => {
    ffmpeg(inputPath)
      .seekInput(previewSeek)
      .duration(previewDuration)
      .videoCodec('libx264')
      .noAudio()
      .outputOptions([
        '-movflags', 'faststart',
        '-preset', 'veryfast',
        '-pix_fmt', 'yuv420p',
        '-vf',
        `scale='min(${PREVIEW_MAX_WIDTH},iw)':-2`,
      ])
      .output(previewPath)
      .on('end', () => resolve())
      .on('error', reject)
      .run();
  });

  const [posterBuffer, previewBuffer] = await Promise.all([
    fs.readFile(posterPath),
    fs.readFile(previewPath),
  ]);
  await fs.rm(tempDir, { recursive: true, force: true });
  return { posterBuffer, previewBuffer };
};

const completeJob = async (
  job: VideoJob,
  metadata: VideoMetadata,
  posterBuffer: Buffer,
  previewBuffer: Buffer,
) => {
  const formData = new FormData();
  formData.set('photoId', job.photoId);
  formData.set('fileNameBase', job.fileNameBase);
  formData.set('metadata', JSON.stringify(metadata));
  formData.set(
    'poster',
    new File([toArrayBuffer(posterBuffer)], `${job.fileNameBase}-poster.jpg`, {
      type: 'image/jpeg',
    }),
  );
  formData.set(
    'preview',
    new File([toArrayBuffer(previewBuffer)], `${job.fileNameBase}-preview.mp4`, {
      type: 'video/mp4',
    }),
  );

  await orchestratorRequest('/jobs/complete', {
    method: 'POST',
    body: formData,
  });
};

const failJob = async (job: VideoJob, error: unknown) => {
  await orchestratorRequest('/jobs/fail', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      photoId: job.photoId,
      transcodeError: error instanceof Error ? error.message : 'Processing failed',
    }),
  }).catch(() => undefined);
};

const processJob = async (job: VideoJob) => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'video-job-'));
  const inputPath = path.join(tempDir, `${job.fileNameBase}.${job.extension || 'mp4'}`);

  try {
    const response = await fetch(job.sourceUrl);
    if (!response.ok) {
      throw new Error(`Failed to download source video (${response.status})`);
    }
    await fs.writeFile(inputPath, Buffer.from(await response.arrayBuffer()));
    const metadata = await probeVideo(inputPath);
    const { posterBuffer, previewBuffer } = await generateDerivatives(
      inputPath,
      job.fileNameBase,
      metadata.durationSeconds,
    );
    await completeJob(job, metadata, posterBuffer, previewBuffer);
  } catch (error) {
    await failJob(job, error);
    throw error;
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
};

const runOnce = async () => {
  const jobs = await claimJobs();
  let processed = 0;
  for (const job of jobs) {
    await processJob(job);
    processed += 1;
  }
  return processed;
};

const main = async () => {
  while (true) {
    try {
      const processed = await runOnce();
      await sleep(processed > 0 ? POLL_INTERVAL_MS : IDLE_INTERVAL_MS);
    } catch (error) {
      console.error(error);
      await sleep(IDLE_INTERVAL_MS);
    }
  }
};

void main();

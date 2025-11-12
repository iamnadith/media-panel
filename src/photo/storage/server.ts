import {
  copyFile,
  deleteFile,
  getFileNamePartsFromStorageUrl,
  moveFile,
  putFile,
  sanitizeStorageFileNameBase,
  deleteFilesWithPrefix,
  getStorageUrlsForPrefix,
  generateStorageId,
} from '@/platforms/storage';
import { removeGpsData, resizeImageToBytes } from '../server';
import {
  generateRandomFileNameForMedia,
  getOptimizedPhotoFileMeta,
} from '.';
import { MediaType, TranscodeStatus } from '..';
import { promises as fs, existsSync } from 'fs';
import os from 'os';
import path from 'path';
import sleep from '@/utility/sleep';
import { TRANSCODE_VIDEOS_ON_ADD, GENERATE_STREAM_DERIVATIVES } from '@/app/config';

const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'webm', 'mkv']);
const PREVIEW_DURATION_SECONDS = 10;
const PREVIEW_MAX_DURATION_RATIO = 0.3;
const PREVIEW_MAX_WIDTH = 720;

type FfmpegModule = typeof import('fluent-ffmpeg');

type VideoTooling = {
  ffmpeg?: FfmpegModule
  ffmpegBinary?: string
  ffprobeBinary?: string
  canProcess: boolean
};

let videoToolingPromise: Promise<VideoTooling> | undefined;

const loadVideoTooling = async (): Promise<VideoTooling> => {
  try {
    const [{ default: ffmpegModule }, ffmpegStaticModule, ffprobeStaticModule] = await Promise.all([
      import('fluent-ffmpeg').catch(() => ({ default: undefined as unknown as FfmpegModule })),
      import('ffmpeg-static').catch(() => ({ default: undefined as unknown as string | undefined })),
      import('ffprobe-static').catch(() => ({ default: undefined as unknown as string | { path?: string } | undefined })),
    ]);

    const ffmpeg = ffmpegModule ?? undefined;

    let ffmpegBinary: string | undefined;
    const ffmpegStaticValue = (ffmpegStaticModule as { default?: string }).default ?? ffmpegStaticModule;
    if (typeof ffmpegStaticValue === 'string' && existsSync(ffmpegStaticValue)) {
      ffmpegBinary = ffmpegStaticValue;
    }

    let ffprobeBinary: string | undefined;
    const ffprobeStaticValue = (ffprobeStaticModule as { default?: string | { path?: string } }).default ?? ffprobeStaticModule;
    if (typeof ffprobeStaticValue === 'string' && existsSync(ffprobeStaticValue)) {
      ffprobeBinary = ffprobeStaticValue;
    } else if (ffprobeStaticValue && typeof ffprobeStaticValue === 'object' && 'path' in ffprobeStaticValue) {
      const candidate = ffprobeStaticValue.path;
      if (candidate && existsSync(candidate)) {
        ffprobeBinary = candidate;
      }
    }

    if (ffmpeg && ffmpegBinary) {
      ffmpeg.setFfmpegPath(ffmpegBinary);
    }
    if (ffmpeg && ffprobeBinary) {
      ffmpeg.setFfprobePath(ffprobeBinary);
    }

    const canProcess = Boolean(
      (ffmpeg as unknown) &&
      (ffmpegBinary ?? '') &&
      (ffprobeBinary ?? ''),
    );

    return {
      ffmpeg,
      ffmpegBinary,
      ffprobeBinary,
      canProcess,
    };
  } catch (error) {
    console.warn('Video tooling unavailable', error);
    return {
      canProcess: false,
    };
  }
};

const getVideoTooling = () => {
  videoToolingPromise = videoToolingPromise ?? loadVideoTooling();
  return videoToolingPromise;
};

const conversionQueueState: {
  tail: Promise<void>
  inFlight: Map<string, Promise<ConvertUploadToMediaResult>>
} = {
  tail: Promise.resolve(),
  inFlight: new Map(),
};

const enqueueConversion = <T>(task: () => Promise<T>) => {
  const next = conversionQueueState.tail.then(() => task());
  conversionQueueState.tail = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
};

const conversionKeyForArgs = ({
  uploadUrl,
  originalFileName,
  mediaType,
}: {
  uploadUrl: string
  originalFileName?: string
  mediaType?: MediaType
}) => {
  const [normalizedUrl] = decodeURIComponent(uploadUrl ?? '').split('?');
  const { fileName } = getFileNamePartsFromStorageUrl(normalizedUrl);
  return [
    normalizedUrl,
    fileName,
    originalFileName?.trim().toLowerCase() ?? '',
    mediaType ?? '',
  ].join('::');
};

type RetryOptions = {
  attempts?: number
  delayMs?: number
  label?: string
};

const withRetry = async <T>(
  operation: () => Promise<T>,
  { attempts = 3, delayMs = 400, label }: RetryOptions = {},
): Promise<T> => {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt === attempts) {
        throw error;
      }
      if (label) {
        console.warn(`Retrying ${label} (${attempt}/${attempts})`, error);
      }
      await sleep(delayMs * attempt);
    }
  }
  throw lastError ?? new Error('Unknown retry error');
};

type VideoMetadata = {
  durationSeconds?: number
  frameRate?: number
  mediaWidth?: number
  mediaHeight?: number
};

type ConvertUploadToMediaArgs = {
  uploadUrl: string
  fileBytes?: ArrayBuffer
  shouldStripGpsData?: boolean
  shouldDeleteOrigin?: boolean
  mediaType?: MediaType
  originalFileName?: string
  overwriteTarget?: {
    url: string
    posterUrl?: string
    previewUrl?: string
  }
  preferredFileNameBase?: string
  deferTranscode?: boolean
};

export type ConvertUploadToMediaResult = VideoMetadata & {
  url: string
  mediaType: MediaType
  posterUrl?: string
  previewUrl?: string
  transcodeStatus?: TranscodeStatus
  transcodeError?: string
};

const withTempDir = async <T>(callback: (tempDir: string) => Promise<T>) => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'exif-media-'));
  try {
    return await callback(tempDir);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
};

const probeVideo = async (
  inputPath: string,
  ffmpegInstance: FfmpegModule,
): Promise<VideoMetadata> =>
  new Promise((resolve, reject) => {
    ffmpegInstance(inputPath).ffprobe((error, data) => {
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

const generateVideoDerivatives = async ({
  tempDir,
  inputPath,
  fileNameBase,
  durationSeconds,
  ffmpegInstance,
}: {
  tempDir: string
  inputPath: string
  fileNameBase: string
  durationSeconds?: number
  ffmpegInstance: FfmpegModule
}) => {
  const posterFilePath = path.join(tempDir, `${fileNameBase}-poster.jpg`);
  // We'll choose preview extension dynamically based on successful codec
  let previewFilePath = path.join(tempDir, `${fileNameBase}-preview.mp4`);
  const safeDuration = (typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds > 0)
    ? durationSeconds
    : 0;
  const desiredStart = 60; // 1 minute
  const desiredEnd = 300; // 5 minutes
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
  // Generate poster (JPEG)
  await new Promise<void>((resolve, reject) => {
    ffmpegInstance(inputPath)
      .seekInput(midpoint)
      .frames(1)
      .outputOptions(['-qscale:v 2'])
      .output(posterFilePath)
      .on('end', () => resolve())
      .on('error', reject)
      .run();
  });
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
  // Try to create a short preview clip with fallbacks
  const tryPreview = async (): Promise<string | undefined> => {
    // Attempt MP4 (H.264)
    try {
      await new Promise<void>((resolve, reject) => {
        ffmpegInstance(inputPath)
          .seekInput(previewSeek)
          .duration(previewDuration)
          .videoCodec('libx264')
          .noAudio()
          .outputOptions([
            '-movflags', 'faststart',
            '-preset', 'veryfast',
            `-vf`,
            `scale='min(${PREVIEW_MAX_WIDTH},iw)':-2`,
          ])
          .output(previewFilePath)
          .on('end', () => resolve())
          .on('error', reject)
          .run();
      });
      return previewFilePath;
    } catch {}

    // Attempt MP4 (H.265)
    try {
      previewFilePath = path.join(tempDir, `${fileNameBase}-preview.mp4`);
      await new Promise<void>((resolve, reject) => {
        ffmpegInstance(inputPath)
          .seekInput(previewSeek)
          .duration(previewDuration)
          .videoCodec('libx265')
          .noAudio()
          .outputOptions([
            '-movflags', 'faststart',
            '-preset', 'veryfast',
            `-vf`,
            `scale='min(${PREVIEW_MAX_WIDTH},iw)':-2`,
          ])
          .output(previewFilePath)
          .on('end', () => resolve())
          .on('error', reject)
          .run();
      });
      return previewFilePath;
    } catch {}

    // Attempt WebM (VP9)
    try {
      previewFilePath = path.join(tempDir, `${fileNameBase}-preview.webm`);
      await new Promise<void>((resolve, reject) => {
        ffmpegInstance(inputPath)
          .seekInput(previewSeek)
          .duration(previewDuration)
          .videoCodec('libvpx-vp9')
          .noAudio()
          .outputOptions([
            `-vf`,
            `scale='min(${PREVIEW_MAX_WIDTH},iw)':-2`,
            '-deadline', 'realtime',
          ])
          .output(previewFilePath)
          .on('end', () => resolve())
          .on('error', reject)
          .run();
      });
      return previewFilePath;
    } catch {}

    return undefined;
  };

  const preview = await tryPreview().catch(() => undefined);
  return {
    posterFilePath,
    previewFilePath: preview,
  };
};

// Build and store a JSON manifest of available subtitle sidecars for a given base
const buildAndStoreSubtitlesManifest = async (fileNameBase: string) => {
  const existing = await getStorageUrlsForPrefix(fileNameBase).catch(() => []);
  const tracks = existing
    .filter(({ fileName }) => /-subtitles(\.[a-zA-Z0-9_-]+)?\.vtt$/i.test(fileName))
    .map(({ fileName, url }) => {
      const match = fileName.match(/-subtitles\.([a-zA-Z0-9_-]+)\.vtt$/i);
      const lang = match?.[1] || 'default';
      return { src: url, lang, label: lang.toUpperCase() };
    });
  const manifest = JSON.stringify({ tracks }, null, 0);
  await withRetry(
    () => putFile(Buffer.from(manifest), `${fileNameBase}-subtitles.json`),
    { label: `store subtitles manifest ${fileNameBase}` },
  ).catch(() => undefined);
};

// Convert arbitrary subtitle uploads to WebVTT and store
export const storeUploadedSubtitles = async ({
  fileNameBase,
  files,
  lang,
}: {
  fileNameBase: string
  files: { name: string, bytes: ArrayBuffer }[]
  lang: string
}) => {
  const videoTooling = await getVideoTooling();
  if (!videoTooling.ffmpeg) {
    throw new Error('Video processing unavailable');
  }
  await withTempDir(async (tempDir) => {
    const written: string[] = [];
    for (const f of files) {
      const local = path.join(tempDir, f.name);
      await fs.writeFile(local, Buffer.from(f.bytes));
      written.push(local);
    }
    let primary = written[0];
    const idx = written.find(p => p.toLowerCase().endsWith('.idx'));
    if (idx) { primary = idx; }
    const outVtt = path.join(tempDir, `${fileNameBase}-subtitles.${lang}.vtt`);
    await new Promise<void>((resolve, reject) => {
      videoTooling.ffmpeg!(primary)
        .noVideo()
        .noAudio()
        .format('webvtt')
        .output(outVtt)
        .on('end', () => resolve())
        .on('error', reject)
        .run();
    });
    const vttBuffer = await fs.readFile(outVtt);
    await withRetry(
      () => putFile(vttBuffer, `${fileNameBase}-subtitles.${lang}.vtt`),
      { label: `store uploaded subtitles ${fileNameBase} (${lang})` },
    );
  });
  await buildAndStoreSubtitlesManifest(fileNameBase);
};

const storeOptimizedPhotos = async (
  url: string,
  fileBytes: ArrayBuffer,
) => {
  const { fileNameBase } = getFileNamePartsFromStorageUrl(url);
  const optimizedPhotoFileMeta = getOptimizedPhotoFileMeta(fileNameBase);
  for (const { fileName, size, quality } of optimizedPhotoFileMeta) {
    const resized = await resizeImageToBytes(fileBytes, size, quality);
    await withRetry(
      () => putFile(resized, fileName),
      { label: `put optimized photo ${fileName}` },
    );
  }
  return url;
};

const determineMediaType = (
  fileExtension?: string,
  explicitMediaType?: MediaType,
): MediaType =>
  explicitMediaType
    ? explicitMediaType
    : fileExtension && VIDEO_EXTENSIONS.has(fileExtension.toLowerCase())
      ? 'video'
      : 'photo';

const convertUploadToMediaInternal = async ({
  uploadUrl,
  fileBytes: providedFileBytes,
  shouldStripGpsData,
  shouldDeleteOrigin = true,
  mediaType: explicitMediaType,
  originalFileName,
  overwriteTarget,
  preferredFileNameBase,
  deferTranscode,
}: ConvertUploadToMediaArgs): Promise<ConvertUploadToMediaResult> => {
  const {
    fileExtension,
    fileName: uploadFileName,
  } = getFileNamePartsFromStorageUrl(uploadUrl);
  const extensionFromUpload = fileExtension?.toLowerCase() ?? '';
  // If we fall back to the upload file name, strip any leading
  // "upload-" prefix so we preserve the original filename base.
  // This prevents generating new suffixed duplicates on sync/backfill.
  const fallbackBaseFromUpload = uploadFileName
    ? sanitizeStorageFileNameBase(
      uploadFileName
        .replace(/\.[^/.]+$/, '')
        .replace(/^upload[-_\s]+/i, ''),
    )
    : undefined;
  const providedOriginalFileName = originalFileName?.trim();
  const baseFromOriginal = providedOriginalFileName
    ? sanitizeStorageFileNameBase(
      providedOriginalFileName.replace(/\.[^/.]+$/, ''),
    )
    : undefined;
  const extensionFromOriginal = providedOriginalFileName
    ?.split('.')
    .pop()
    ?.toLowerCase();
  const mediaType = determineMediaType(extensionFromUpload, explicitMediaType);
  const extension = (
    extensionFromUpload ||
    extensionFromOriginal ||
    (mediaType === 'photo' ? 'jpg' : 'mp4')
  ).toLowerCase();
  let fileNameBase = preferredFileNameBase
    ?? (mediaType === 'video'
      ? (baseFromOriginal || fallbackBaseFromUpload || generateRandomFileNameForMedia('video'))
      : generateRandomFileNameForMedia(mediaType));
  const overwriteTargetFile = overwriteTarget?.url
    ? getFileNamePartsFromStorageUrl(overwriteTarget.url)
    : undefined;
  if (overwriteTargetFile?.fileNameBase) {
    fileNameBase = overwriteTargetFile.fileNameBase;
  }
  const resolveUniqueDestination = async (
    base: string,
    ext: string,
  ) => {
    const normalizedBase = sanitizeStorageFileNameBase(base);
    const normalizedExtension = ext.toLowerCase();
    const existing = await getStorageUrlsForPrefix(normalizedBase)
      .catch(() => []);
    const existingNames = new Set(
      existing.map(({ fileName }) => fileName.toLowerCase()),
    );
    let candidateBase = normalizedBase;
    let candidateFileName = `${candidateBase}.${normalizedExtension}`;
    // Prefer overwriting the exact filename for videos instead of
    // generating a new random-suffixed duplicate when a file already
    // exists with the same base. This guarantees a stable name.
    const allowOverwriteExact = mediaType === 'video';
    if (allowOverwriteExact && existingNames.has(candidateFileName.toLowerCase())) {
      return {
        fileNameBase: candidateBase,
        fileName: candidateFileName,
      };
    }
    let attempt = 0;
    while (
      existingNames.has(candidateFileName.toLowerCase()) &&
      attempt < 10
    ) {
      const suffix = generateStorageId().slice(0, 6);
      candidateBase = `${normalizedBase}-${suffix}`;
      candidateFileName = `${candidateBase}.${normalizedExtension}`;
      attempt += 1;
    }
    if (existingNames.has(candidateFileName.toLowerCase())) {
      throw new Error(`Unable to resolve unique storage filename for ${normalizedBase}`);
    }
    return {
      fileNameBase: candidateBase,
      fileName: candidateFileName,
    };
  };

  let fileName: string;
  if (preferredFileNameBase) {
    fileNameBase = preferredFileNameBase;
    fileName = `${fileNameBase}.${extension}`;
  } else {
    const {
      fileNameBase: uniqueFileNameBase,
      fileName: uniqueFileName,
    } = overwriteTargetFile?.fileName
      ? {
        fileNameBase,
        fileName: overwriteTargetFile.fileName,
      }
      : await resolveUniqueDestination(fileNameBase, extension);
    fileNameBase = uniqueFileNameBase;
    fileName = uniqueFileName;
  }

  if (preferredFileNameBase || overwriteTargetFile?.fileNameBase) {
    const prefixesToClear = new Set<string>();
    if (preferredFileNameBase && preferredFileNameBase !== fileNameBase) {
      prefixesToClear.add(preferredFileNameBase);
    }
    if (overwriteTargetFile?.fileNameBase && overwriteTargetFile.fileNameBase !== fileNameBase) {
      prefixesToClear.add(overwriteTargetFile.fileNameBase);
    }
    for (const prefix of prefixesToClear) {
      if (prefix) {
        await deleteFilesWithPrefix(prefix).catch(() => undefined);
      }
    }
  }

  const fileBytes = providedFileBytes ??
    await withRetry(async () => {
      const response = await fetch(uploadUrl);
      if (!response.ok) {
        throw new Error(`Failed to download upload (${response.status})`);
      }
      return response.arrayBuffer();
    }, {
      label: `download upload ${fileName}`,
    });

  if (!fileBytes) {
    throw new Error(`Unable to retrieve bytes for upload ${uploadUrl}`);
  }

  if (mediaType === 'photo') {
    let destinationUrl: string;
    if (shouldStripGpsData) {
      const fileWithoutGps = await removeGpsData(fileBytes);
      destinationUrl = await withRetry(
        () => putFile(fileWithoutGps, fileName),
        { label: `store stripped photo ${fileName}` },
      );
      if (shouldDeleteOrigin) {
        await withRetry(
          () => deleteFile(uploadUrl),
          { label: `cleanup original upload ${fileName}`, attempts: 2 },
        ).catch(() => undefined);
      }
    } else {
      if (overwriteTarget?.url) {
        await deleteFile(overwriteTarget.url).catch(() => undefined);
      }
      destinationUrl = await withRetry(
        () => (shouldDeleteOrigin
          ? moveFile(uploadUrl, fileName)
          : copyFile(uploadUrl, fileName)),
        { label: `transfer photo upload ${fileName}` },
      );
    }
    const url = await storeOptimizedPhotos(destinationUrl, fileBytes);
    return {
      url,
      mediaType,
      transcodeStatus: 'ready',
    };
    }

  let url = await withRetry(
    () => (shouldDeleteOrigin
      ? moveFile(uploadUrl, fileName)
      : copyFile(uploadUrl, fileName)),
    { label: `transfer media upload ${fileName}` },
  );

  const videoTooling = await getVideoTooling();
  const canProcessVideo = videoTooling.canProcess && Boolean(videoTooling.ffmpeg);
  const shouldTranscodeNow = !deferTranscode && canProcessVideo;

  let posterUrl: string | undefined;
  let previewUrl: string | undefined;
  let transcodeStatus: ConvertUploadToMediaResult['transcodeStatus'] =
    shouldTranscodeNow ? 'processing' : (canProcessVideo ? 'pending' : 'failed');
  let transcodeError: string | undefined =
    shouldTranscodeNow ? undefined : (canProcessVideo ? 'Transcoding deferred' : 'Video processing unavailable');
  let metadata: VideoMetadata = {};

  if (shouldTranscodeNow && videoTooling.ffmpeg) {
    try {
      metadata = await withTempDir(async (tempDir) => {
        const inputPath = path.join(tempDir, `source.${extension || 'mp4'}`);
        await fs.writeFile(inputPath, Buffer.from(fileBytes));
        const probed = await probeVideo(inputPath, videoTooling.ffmpeg!);
        try {
          const { posterFilePath, previewFilePath } = await generateVideoDerivatives({
            tempDir,
            inputPath,
            fileNameBase,
            durationSeconds: probed.durationSeconds,
            ffmpegInstance: videoTooling.ffmpeg!,
          });
          const posterBuffer = await fs.readFile(posterFilePath);
          posterUrl = await withRetry(
            () => putFile(posterBuffer, `${fileNameBase}-poster.jpg`),
            { label: `store video poster ${fileNameBase}` },
          );
          if (previewFilePath) {
            try {
              const previewBuffer = await fs.readFile(previewFilePath);
              const ext = path.extname(previewFilePath).replace(/^\./, '') || 'mp4';
              previewUrl = await withRetry(
                () => putFile(previewBuffer, `${fileNameBase}-preview.${ext}`),
                { label: `store video preview ${fileNameBase}` },
              );
            } catch (err) {
              // Keep going if preview fails; poster is sufficient
              transcodeError = (err as any)?.message || transcodeError;
            }
          }
          if (GENERATE_STREAM_DERIVATIVES) {
            try {
              const streamMp4Path = path.join(tempDir, `${fileNameBase}-stream.mp4`);
              await new Promise<void>((resolve, reject) => {
                videoTooling.ffmpeg!(inputPath)
                  .outputOptions(['-movflags', 'faststart'])
                  .videoCodec('libx264')
                  .audioCodec('aac')
                  .outputOptions(['-preset', 'veryfast', '-crf', '23'])
                  .output(streamMp4Path)
                  .on('end', () => resolve())
                  .on('error', reject)
                  .run();
              });
              const streamMp4Buffer = await fs.readFile(streamMp4Path);
              await withRetry(
                () => putFile(streamMp4Buffer, `${fileNameBase}-stream.mp4`),
                { label: `store stream mp4 ${fileNameBase}` },
              );
            } catch {
              try {
                const streamWebmPath = path.join(tempDir, `${fileNameBase}-stream.webm`);
                await new Promise<void>((resolve, reject) => {
                  videoTooling.ffmpeg!(inputPath)
                    .videoCodec('libvpx-vp9')
                    .audioCodec('libopus')
                    .outputOptions(['-deadline', 'realtime', '-crf', '35'])
                    .output(streamWebmPath)
                    .on('end', () => resolve())
                    .on('error', reject)
                    .run();
                });
                const streamWebmBuffer = await fs.readFile(streamWebmPath);
                await withRetry(
                  () => putFile(streamWebmBuffer, `${fileNameBase}-stream.webm`),
                  { label: `store stream webm ${fileNameBase}` },
                );
              } catch {
                // ignore
              }
            }
          }
          // Attempt to extract first subtitle track as WebVTT sidecar
          try {
            // Probe for subtitle streams and languages
            await new Promise<void>((resolve, reject) => {
              videoTooling.ffmpeg!(inputPath).ffprobe(async (err, data) => {
                if (err) { reject(err); return; }
                const all = (data.streams || []);
                // Collect only subtitle streams and assign a 0..n-1 subtitle index
                const subs = all
                  .map((s: any, i: number) => ({ s, overallIdx: i }))
                  .filter(({ s }) => s?.codec_type === 'subtitle')
                  .map(({ s }, subIdx) => ({ s, subIdx }));
                for (const { subIdx, s } of subs) {
                  const lang: string = ((s as any)?.tags?.language || `track${subIdx}`).toString();
                  const out = path.join(tempDir, `${fileNameBase}-subtitles.${lang}.vtt`);
                  try {
                    await new Promise<void>((r, rej) => {
                      videoTooling.ffmpeg!(inputPath)
                        .outputOptions(['-map', `0:s:${subIdx}`, '-c:s', 'webvtt'])
                        .noVideo()
                        .noAudio()
                        .format('webvtt')
                        .output(out)
                        .on('end', () => r())
                        .on('error', rej)
                        .run();
                    });
                    const buf = await fs.readFile(out);
                    await withRetry(
                      () => putFile(buf, `${fileNameBase}-subtitles.${lang}.vtt`),
                      { label: `store subtitles ${fileNameBase} (${lang})` },
                    );
                  } catch (e) {
                    // ignore individual subtitle extraction failures
                  }
                }
                resolve();
              });
            });
            await buildAndStoreSubtitlesManifest(fileNameBase);
          } catch {
            // No subtitles extracted; ignore
          }
          transcodeStatus = 'ready';
        } catch (error: any) {
          // If poster or preview generation fails, mark as failed but try to continue
          transcodeStatus = 'failed';
          transcodeError = error?.message || 'Video derivative generation failed';
        }
        return probed;
      });
    } catch (error: any) {
      transcodeStatus = 'failed';
      transcodeError = error?.message || 'Video processing failed';
    }
  }

  return {
    url,
    mediaType,
    posterUrl,
    previewUrl,
    transcodeStatus,
    transcodeError,
    ...metadata,
  };
};

export const convertUploadToMedia = async (
  args: ConvertUploadToMediaArgs,
): Promise<ConvertUploadToMediaResult> => {
  const key = conversionKeyForArgs(args);
  const inFlight = conversionQueueState.inFlight.get(key);
  if (inFlight) {
    return inFlight;
  }

  const promise = enqueueConversion(() => convertUploadToMediaInternal(args));
  const wrapped = promise.finally(() => {
    conversionQueueState.inFlight.delete(key);
  });
  conversionQueueState.inFlight.set(key, wrapped);
  return wrapped;
};

export const convertUploadToPhoto = async (
  args: Parameters<typeof convertUploadToMedia>[0],
) =>
  convertUploadToMedia({ ...args, mediaType: 'photo' })
    .then(result => result.url);

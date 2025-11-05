import {
  copyFile,
  deleteFile,
  getFileNamePartsFromStorageUrl,
  moveFile,
  putFile,
  sanitizeStorageFileNameBase,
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

type VideoMetadata = {
  durationSeconds?: number
  frameRate?: number
  mediaWidth?: number
  mediaHeight?: number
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
      const durationSeconds = videoStream?.duration
        ? parseFloat(videoStream.duration)
        : data.format?.duration
          ? typeof data.format.duration === 'string'
            ? parseFloat(data.format.duration)
            : data.format.duration
          : undefined;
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
  const previewFilePath = path.join(tempDir, `${fileNameBase}-preview.mp4`);
  const safeDuration = durationSeconds ?? 0;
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
  return {
    posterFilePath,
    previewFilePath,
  };
};

const storeOptimizedPhotos = async (
  url: string,
  fileBytes: ArrayBuffer,
) => {
  const { fileNameBase } = getFileNamePartsFromStorageUrl(url);
  const optimizedPhotoFileMeta = getOptimizedPhotoFileMeta(fileNameBase);
  for (const { fileName, size, quality } of optimizedPhotoFileMeta) {
    const resized = await resizeImageToBytes(fileBytes, size, quality);
    await putFile(resized, fileName);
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

export const convertUploadToMedia = async ({
  uploadUrl,
  fileBytes: providedFileBytes,
  shouldStripGpsData,
  shouldDeleteOrigin = true,
  mediaType: explicitMediaType,
  originalFileName,
}: {
  uploadUrl: string
  fileBytes?: ArrayBuffer
  shouldStripGpsData?: boolean
  shouldDeleteOrigin?: boolean
  mediaType?: MediaType
  originalFileName?: string
}): Promise<ConvertUploadToMediaResult> => {
  const {
    fileExtension,
    fileName: uploadFileName,
  } = getFileNamePartsFromStorageUrl(uploadUrl);
  const extensionFromUpload = fileExtension?.toLowerCase() ?? '';
  const fallbackBaseFromUpload = uploadFileName
    ? sanitizeStorageFileNameBase(uploadFileName.replace(/\.[^/.]+$/, ''))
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
  const fileNameBase = mediaType === 'video'
    ? (baseFromOriginal || fallbackBaseFromUpload || generateRandomFileNameForMedia('video'))
    : generateRandomFileNameForMedia(mediaType);
  const fileName = `${fileNameBase}.${extension}`;
  const fileBytes = providedFileBytes ??
    await fetch(uploadUrl).then(res => res.arrayBuffer());

  if (!fileBytes) {
    throw new Error(`Unable to retrieve bytes for upload ${uploadUrl}`);
  }

  if (mediaType === 'photo') {
    let destinationUrl: string;
    if (shouldStripGpsData) {
      const fileWithoutGps = await removeGpsData(fileBytes);
      destinationUrl = await putFile(fileWithoutGps, fileName)
        .then(async url => {
          if (url && shouldDeleteOrigin) {
            await deleteFile(uploadUrl);
          }
          return url;
        });
    } else {
      destinationUrl = await (shouldDeleteOrigin
        ? moveFile(uploadUrl, fileName)
        : copyFile(uploadUrl, fileName));
    }
    const url = await storeOptimizedPhotos(destinationUrl, fileBytes);
    return {
      url,
      mediaType,
      transcodeStatus: 'ready',
    };
  }

  const url = await (shouldDeleteOrigin
    ? moveFile(uploadUrl, fileName)
    : copyFile(uploadUrl, fileName));

  const videoTooling = await getVideoTooling();
  const canProcessVideo = videoTooling.canProcess && Boolean(videoTooling.ffmpeg);

  let posterUrl: string | undefined;
  let previewUrl: string | undefined;
  let transcodeStatus: ConvertUploadToMediaResult['transcodeStatus'] =
    canProcessVideo ? 'processing' : 'failed';
  let transcodeError: string | undefined =
    canProcessVideo ? undefined : 'Video processing unavailable';
  let metadata: VideoMetadata = {};

  if (canProcessVideo && videoTooling.ffmpeg) {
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
          const previewBuffer = await fs.readFile(previewFilePath);
          posterUrl = await putFile(posterBuffer, `${fileNameBase}-poster.jpg`);
          previewUrl = await putFile(previewBuffer, `${fileNameBase}-preview.mp4`);
          transcodeStatus = 'ready';
        } catch (error: any) {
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

export const convertUploadToPhoto = async (
  args: Parameters<typeof convertUploadToMedia>[0],
) =>
  convertUploadToMedia({ ...args, mediaType: 'photo' })
    .then(result => result.url);

import {
  copyFile,
  deleteFile,
  getFileNamePartsFromStorageUrl,
  moveFile,
  putFile,
} from '@/platforms/storage';
import { removeGpsData, resizeImageToBytes } from '../server';
import {
  generateRandomFileNameForMedia,
  getOptimizedPhotoFileMeta,
} from '.';
import { MediaType, TranscodeStatus } from '..';
import ffmpeg from 'fluent-ffmpeg';
import ffmpegStatic from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';
import { promises as fs, existsSync } from 'fs';
import os from 'os';
import path from 'path';

const VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'webm', 'mkv']);
const PREVIEW_DURATION_SECONDS = 4;
const PREVIEW_MAX_WIDTH = 720;

const resolvedFfmpegBinary = typeof ffmpegStatic === 'string'
  ? ffmpegStatic
  : undefined;
const resolvedFfprobeBinary = typeof ffprobeStatic === 'string'
  ? ffprobeStatic
  : (ffprobeStatic as { path?: string }).path;

const ffmpegBinary = resolvedFfmpegBinary && existsSync(resolvedFfmpegBinary)
  ? resolvedFfmpegBinary
  : undefined;
const ffprobeBinary = resolvedFfprobeBinary && existsSync(resolvedFfprobeBinary)
  ? resolvedFfprobeBinary
  : undefined;

if (ffmpegBinary) {
  ffmpeg.setFfmpegPath(ffmpegBinary);
}
if (ffprobeBinary) {
  ffmpeg.setFfprobePath(ffprobeBinary);
}

const CAN_PROCESS_VIDEO = Boolean(ffmpegBinary && ffprobeBinary);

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

const probeVideo = async (inputPath: string): Promise<VideoMetadata> =>
  new Promise((resolve, reject) => {
    ffmpeg(inputPath).ffprobe((error, data) => {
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
}: {
  tempDir: string
  inputPath: string
  fileNameBase: string
  durationSeconds?: number
}) => {
  const posterFilePath = path.join(tempDir, `${fileNameBase}-poster.jpg`);
  const previewFilePath = path.join(tempDir, `${fileNameBase}-preview.mp4`);
  const midpoint = Math.max((durationSeconds ?? 0) / 2, 0);
  await new Promise<void>((resolve, reject) => {
    ffmpeg(inputPath)
      .seekInput(midpoint)
      .frames(1)
      .outputOptions(['-qscale:v 2'])
      .output(posterFilePath)
      .on('end', () => resolve())
      .on('error', reject)
      .run();
  });
  const previewSeek = Math.max(midpoint - PREVIEW_DURATION_SECONDS / 2, 0);
  await new Promise<void>((resolve, reject) => {
    ffmpeg(inputPath)
      .seekInput(previewSeek)
      .duration(PREVIEW_DURATION_SECONDS)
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
}: {
  uploadUrl: string
  fileBytes?: ArrayBuffer
  shouldStripGpsData?: boolean
  shouldDeleteOrigin?: boolean
  mediaType?: MediaType
}): Promise<ConvertUploadToMediaResult> => {
  const { fileExtension } = getFileNamePartsFromStorageUrl(uploadUrl);
  const extension = (fileExtension || '').toLowerCase();
  const mediaType = determineMediaType(extension, explicitMediaType);
  const fileNameBase = generateRandomFileNameForMedia(mediaType);
  const fileName = `${fileNameBase}.${extension || (mediaType === 'photo' ? 'jpg' : 'mp4')}`;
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

  let posterUrl: string | undefined;
  let previewUrl: string | undefined;
  let transcodeStatus: ConvertUploadToMediaResult['transcodeStatus'] =
    CAN_PROCESS_VIDEO ? 'processing' : 'failed';
  let transcodeError: string | undefined =
    CAN_PROCESS_VIDEO ? undefined : 'FFmpeg binaries are unavailable';
  let metadata: VideoMetadata = {};

  try {
    metadata = await withTempDir(async (tempDir) => {
      const inputPath = path.join(tempDir, `source.${extension || 'mp4'}`);
      await fs.writeFile(inputPath, Buffer.from(fileBytes));
      const probed = CAN_PROCESS_VIDEO
        ? await probeVideo(inputPath)
        : {};
      if (!CAN_PROCESS_VIDEO) {
        return probed;
      }
      try {
        const { posterFilePath, previewFilePath } = await generateVideoDerivatives({
          tempDir,
          inputPath,
          fileNameBase,
          durationSeconds: probed.durationSeconds,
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

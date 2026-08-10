const MP4_LIKE_EXTENSIONS = new Set(['mp4', 'm4v', 'mov']);
const MOBILE_VIDEO_CODECS = new Set(['h264', 'avc1']);
const MOBILE_AUDIO_CODECS = new Set(['aac', 'mp3']);
export const needsCompatibilityStream = (extension, metadata) => {
    const normalizedExtension = extension?.toLowerCase() || '';
    const videoCodec = metadata.videoCodec?.toLowerCase() || '';
    const audioCodec = metadata.audioCodec?.toLowerCase();
    return !MP4_LIKE_EXTENSIONS.has(normalizedExtension) ||
        !MOBILE_VIDEO_CODECS.has(videoCodec) ||
        Boolean(audioCodec && !MOBILE_AUDIO_CODECS.has(audioCodec));
};

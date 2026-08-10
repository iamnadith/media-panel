import { getCompatibilityPlaybackUrl } from '@/media/compatibility-playback';

describe('getCompatibilityPlaybackUrl', () => {
  it('derives a stream URL from an original video', () => {
    expect(getCompatibilityPlaybackUrl(
      'https://storage.example/media/319492365194.mkv',
    )).toBe('https://storage.example/media/319492365194-stream.mp4');
  });

  it(
    'derives a stream URL from a generated preview and preserves queries',
    () => {
      expect(getCompatibilityPlaybackUrl(
        'https://storage.example/media/319492365194-preview.mp4?token=abc',
      )).toBe(
        'https://storage.example/media/319492365194-stream.mp4?token=abc',
      );
    },
  );

  it('supports relative storage URLs and alternate stream extensions', () => {
    expect(getCompatibilityPlaybackUrl(
      '/media/319492365194-preview.mp4?download=1',
      'webm',
    )).toBe('/media/319492365194-stream.webm?download=1');
  });
});

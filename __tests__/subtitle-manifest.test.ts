import { getSubtitleManifestBaseUrl } from '@/media/subtitle-manifest';

describe('subtitle manifest location', () => {
  it('uses the root derivative base for originals stored in upload folders', () => {
    expect(getSubtitleManifestBaseUrl({
      originalUrl: 'https://storage.example/uploads/folder/124399888136.mkv',
      posterUrl: 'https://storage.example/124399888136-poster.jpg',
      previewUrl: 'https://storage.example/124399888136-preview.mp4',
    })).toBe('https://storage.example/124399888136');
  });

  it('falls back to the original base when no derivative exists', () => {
    expect(getSubtitleManifestBaseUrl({
      originalUrl: 'https://storage.example/video.mkv?token=1',
    })).toBe('https://storage.example/video');
  });
});

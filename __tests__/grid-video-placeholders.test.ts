import sharp from 'sharp';
import type { Media } from '@/media';
import { compactGridVideoPlaceholders } from '@/media/grid-video-placeholders';

const webpPrefix = 'data:image/webp;base64,';
const video = {
  id: 'video',
  mediaType: 'video',
  posterUrl: '/video-poster.jpg',
  previewUrl: '/video-preview.mp4',
} as Media;

it('reduces a large grid placeholder and preserves the media sources', async () => {
  const width = 640;
  const height = 360;
  const pixels = Buffer.alloc(width * height);
  const blockSize = 4;
  const blocksPerRow = width / blockSize;
  const blockColors = Buffer.alloc(blocksPerRow * (height / blockSize));
  let value = 12345;
  for (let index = 0; index < blockColors.length; index++) {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    blockColors[index] = value >>> 24;
  }
  for (let index = 0; index < pixels.length; index++) {
    const x = index % width;
    const y = Math.floor(index / width);
    pixels[index] = blockColors[
      Math.floor(y / blockSize) * blocksPerRow + Math.floor(x / blockSize)
    ];
  }
  const inlinePoster = await sharp(pixels, { raw: { width, height, channels: 1 } })
    .webp({ quality: 55 })
    .toBuffer();
  const blurData = webpPrefix + inlinePoster.toString('base64');
  const primary = { ...video, id: 'primary', blurData };
  const second = { ...video, id: 'same-loading-image', blurData };
  const encode = jest.spyOn(sharp.prototype, 'toBuffer');
  try {
    const [[result, unchangedPrimary], [duplicate]] = await Promise.all([
      compactGridVideoPlaceholders([{ ...video, blurData }, primary], primary.id),
      compactGridVideoPlaceholders([second]),
    ]);
    expect(encode).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject(video);
    expect(duplicate).toMatchObject({ ...second, blurData: result.blurData });
    expect(unchangedPrimary).toBe(primary);
    expect(result.blurData!.length).toBeLessThan(blurData.length);
    const bytes = Buffer.from(result.blurData!.slice(webpPrefix.length), 'base64');
    await expect(sharp(bytes).metadata()).resolves.toMatchObject({
      width: 192,
      height: 108,
    });
  } finally {
    encode.mockRestore();
  }
});

it('keeps the original fallback when the poster is unavailable or invalid', async () => {
  const blurData = webpPrefix + 'A'.repeat(7000);
  const invalid = { ...video, blurData };
  const noPoster = { ...invalid, posterUrl: undefined };
  const photo = { ...invalid, mediaType: 'photo' } satisfies Media;
  const original = [invalid, noPoster, photo];
  const results = await compactGridVideoPlaceholders(original);

  expect(results).toBe(original);
});

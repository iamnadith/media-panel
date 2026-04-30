import { descriptionForMedia, Media } from '@/media';

const PHOTO: Partial<Media> = {
  takenAt: new Date('2025-01-01 12:00:00'),
  mediaType: 'photo',
};

const PHOTO_SEMANTIC: Partial<Media> = {
  ...PHOTO,
  semanticDescription: 'Semantic Description',
};

const PHOTO_CAPTION: Partial<Media> = {
  ...PHOTO_SEMANTIC,
  caption: 'Caption',
};

describe('Should generate photo description', () => {
  it('with caption', () => {
    expect(descriptionForMedia(PHOTO_CAPTION as Media))
      .toBe('Caption');
  });
  it('with semantic description (disabled)', () => {
    expect(descriptionForMedia(PHOTO_SEMANTIC as Media))
      .toBe('01 JAN 2025 12:00PM');
  });
  it('with semantic description (enabled)', () => {
    expect(descriptionForMedia(PHOTO_SEMANTIC as Media, true))
      .toBe('Semantic Description');
  });
  it('with date', () => {
    expect(descriptionForMedia(PHOTO as Media))
      .toBe('01 JAN 2025 12:00PM');
  });
});

import MediaCategoryPage from '../app/category/[category]/[photoId]/page';
import MediaCameraPage from '../app/shot-on/[make]/[model]/[photoId]/page';
import MediaLensPage from '../app/lens/[make]/[model]/[photoId]/page';
import MediaFilmPage from '../app/film/[film]/[photoId]/page';
import MediaRecipePage from '../app/recipe/[recipe]/[photoId]/page';
import { getMediaDetailPrimary, getMediaMetaCached, getMediaNearIdCached } from '@/media/cache';
import { getCollectionDetailPrimary } from '@/media/collection-media-detail';
import { getStringEntityDetailPrimary, getStringEntityMediaNearIdCached } from '@/media/stringEntityPage';
import type { Media } from '@/media';

jest.mock('next/navigation', () => ({
  redirect: (path: string) => { throw new Error(`Redirected to ${path}`); },
}));
jest.mock('../src/app/path', () => ({ PATH_ROOT: '/', MISSING_FIELD: '-' }));
jest.mock('../src/media', () => ({ RELATED_GRID_MEDIA_TO_SHOW: 12 }));
jest.mock('../src/media/cache', () => ({
  getMediaDetailPrimary: jest.fn(), getMediaMetaCached: jest.fn(), getMediaNearIdCached: jest.fn(),
}));
jest.mock('../src/media/stringEntityPage', () => ({
  getStringEntityDetailPrimary: jest.fn(),
  getStringEntityMediaNearIdCached: jest.fn(),
  getStringEntityOptions: (key: string, value: string) => ({ [key]: value }),
  getStringEntityPath: jest.fn(),
}));
jest.mock('../src/media/MediaDetailPage', () => () => null);
jest.mock('../src/media/MediaStringEntity', () => ({ MediaStringEntityHeader: () => null }));

const loadNearby = jest.mocked(getStringEntityMediaNearIdCached);
const loadPrimary = jest.mocked(getStringEntityDetailPrimary);
const loadMetadata = jest.mocked(getMediaMetaCached);
const openCategory = () => MediaCategoryPage({
  params: Promise.resolve({ photoId: 'selected', category: 'rock%20music' }),
});
const unknownMedia = { photo: undefined, photos: [], photosGrid: [], indexNumber: undefined };
const photo = { id: 'selected' } as Media;
const validMedia = { ...unknownMedia, photo, photos: [photo], indexNumber: 2 };

beforeEach(() => jest.resetAllMocks());

it('renders a category detail while the neighbours and collection count are both pending', async () => {
  let finishPrimary!: (value: Media) => void;
  loadPrimary.mockReturnValueOnce(new Promise(resolve => { finishPrimary = resolve; }));
  let finishNearby!: (value: typeof validMedia) => void;
  loadNearby.mockReturnValueOnce(new Promise(resolve => { finishNearby = resolve; }));
  let finishMetadata!: (value: Awaited<ReturnType<typeof loadMetadata>>) => void;
  loadMetadata.mockReturnValueOnce(new Promise(resolve => { finishMetadata = resolve; }));

  const page = openCategory();
  await Promise.resolve();
  expect(loadNearby).toHaveBeenCalledWith('selected', 'category', 'rock music');
  expect(loadMetadata).not.toHaveBeenCalled();

  finishPrimary(photo);
  const view = await page;
  expect(loadMetadata).toHaveBeenCalledWith({ category: 'rock music' });
  expect(view.props).toMatchObject({ photo, photos: [photo] });
  finishNearby(validMedia);
  await expect(view.props.detailNavigation).resolves.toMatchObject({ photos: [photo], indexNumber: 2 });
  finishMetadata({ count: 80, dateRange: undefined });
  await expect(view.props.collectionMetadata).resolves.toMatchObject({ count: 80 });
});

it('redirects missing media without a count even when the related read fails', async () => {
  loadPrimary.mockResolvedValueOnce(undefined);
  loadNearby.mockRejectedValueOnce(new Error('Related media unavailable'));

  await expect(openCategory()).rejects.toThrow('Redirected to /');
  expect(loadMetadata).not.toHaveBeenCalled();
});

it('reports the metadata error when the requested media exists', async () => {
  loadPrimary.mockResolvedValueOnce(photo);
  loadNearby.mockResolvedValueOnce(validMedia);
  loadMetadata.mockRejectedValueOnce(new Error('Metadata unavailable'));

  const view = await openCategory();
  await expect(view.props.collectionMetadata).rejects.toThrow('Metadata unavailable');
});

it('loads camera counts in parallel and keeps the original camera label', async () => {
  const camera = { make: 'Sony Corporation', model: 'Alpha 7' };
  jest.mocked(getMediaDetailPrimary).mockResolvedValueOnce({ ...photo, ...camera });
  let resolveNearby!: (value: typeof validMedia) => void;
  jest.mocked(getMediaNearIdCached).mockReturnValueOnce(new Promise(resolve => {
    resolveNearby = resolve;
  }));
  loadMetadata.mockResolvedValueOnce({ count: 25, dateRange: undefined });

  const page = MediaCameraPage({ params: Promise.resolve({
    photoId: 'selected', make: 'sony-corporation', model: 'alpha-7',
  }) });
  const view = await page;
  expect(loadMetadata).toHaveBeenCalledWith({
    camera: { make: 'sony-corporation', model: 'alpha-7' },
  });
  expect(view.props.camera).toEqual(camera);
  resolveNearby({ ...validMedia, photo: { ...photo, ...camera } });
  await expect(view.props.detailNavigation).resolves.toMatchObject({ indexNumber: 2 });
  await expect(view.props.collectionMetadata).resolves.toMatchObject({ count: 25 });
  expect(loadMetadata).toHaveBeenCalledTimes(1);
});

it('uses canonical lens counts when a stale route omits the actual lens make', async () => {
  const lens = { make: 'SIGMA', model: '30mm F1.4' };
  jest.mocked(getMediaDetailPrimary).mockResolvedValueOnce({
    ...photo, lensMake: lens.make, lensModel: lens.model,
  });
  jest.mocked(getMediaNearIdCached).mockResolvedValueOnce({
    ...validMedia, photo: { ...photo, lensMake: lens.make, lensModel: lens.model },
  });
  loadMetadata.mockResolvedValueOnce({ count: 17, dateRange: undefined });

  const view = await MediaLensPage({ params: Promise.resolve({
    photoId: 'selected', make: '-', model: '30mm-f1.4',
  }) });
  expect(view.props.lens).toEqual(lens);
  await expect(view.props.collectionMetadata).resolves.toMatchObject({ count: 17 });
  expect(loadMetadata.mock.calls).toEqual([[{ lens }]]);
});

it('keeps public media out of the private detail and hidden media out of public details', async () => {
  const primary = jest.mocked(getMediaDetailPrimary);
  const hidden = { ...photo, hidden: true };
  primary.mockResolvedValueOnce(photo).mockResolvedValueOnce(hidden).mockResolvedValueOnce(hidden);
  await expect(getCollectionDetailPrimary(photo.id, 'only')).resolves.toBeUndefined();
  await expect(getCollectionDetailPrimary(photo.id)).resolves.toBeUndefined();
  await expect(getCollectionDetailPrimary(photo.id, 'only')).resolves.toBe(hidden);
  expect(primary.mock.calls).toEqual([[photo.id, true], [photo.id, false], [photo.id, true]]);
});

it.each([
  [{ film: 'sample' }, () => MediaFilmPage({ params: Promise.resolve({ photoId: 'selected', film: 'sample' }) })],
  [{ recipe: 'sample' }, () => MediaRecipePage({ params: Promise.resolve({ photoId: 'selected', recipe: 'sample' }) })],
] as const)('keeps the full neighboring records for the recipe overlay in %j', async (category, openPage) => {
  jest.mocked(getMediaDetailPrimary).mockResolvedValueOnce(photo);
  jest.mocked(getMediaNearIdCached).mockResolvedValueOnce(validMedia);
  loadMetadata.mockResolvedValueOnce({ count: 25, dateRange: undefined });
  const view = await openPage();
  expect(view.props.photo).toBe(photo);
  expect(getMediaNearIdCached).toHaveBeenCalledWith(
    photo.id, expect.objectContaining(category), expect.any(Function), 'full',
  );
});

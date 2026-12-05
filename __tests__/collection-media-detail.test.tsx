import MediaCategoryPage from '../app/category/[category]/[photoId]/page';
import MediaCameraPage from '../app/shot-on/[make]/[model]/[photoId]/page';
import MediaLensPage from '../app/lens/[make]/[model]/[photoId]/page';
import { getMediaMetaCached, getMediaNearIdCached } from '@/media/cache';
import { getStringEntityDetailPrimary, getStringEntityMediaNearIdCached } from '@/media/stringEntityPage';
import type { Media } from '@/media';

jest.mock('next/navigation', () => ({
  redirect: (path: string) => { throw new Error(`Redirected to ${path}`); },
}));
jest.mock('../src/app/path', () => ({ PATH_ROOT: '/', MISSING_FIELD: '-' }));
jest.mock('../src/media', () => ({ RELATED_GRID_MEDIA_TO_SHOW: 12 }));
jest.mock('../src/media/cache', () => ({
  getMediaMetaCached: jest.fn(), getMediaNearIdCached: jest.fn(),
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
  loadPrimary.mockResolvedValueOnce(photo);
  let finishNearby!: (value: typeof validMedia) => void;
  loadNearby.mockReturnValueOnce(new Promise(resolve => { finishNearby = resolve; }));
  let finishMetadata!: (value: Awaited<ReturnType<typeof loadMetadata>>) => void;
  loadMetadata.mockReturnValueOnce(new Promise(resolve => { finishMetadata = resolve; }));

  const page = openCategory();
  await Promise.resolve();
  expect(loadNearby).toHaveBeenCalledWith('selected', 'category', 'rock music');
  expect(loadMetadata).toHaveBeenCalledWith({ category: 'rock music' });

  const view = await page;
  expect(view.props).toMatchObject({ photo, photos: [photo] });
  finishNearby(validMedia);
  await expect(view.props.detailNavigation).resolves.toMatchObject({ photos: [photo], indexNumber: 2 });
  finishMetadata({ count: 80, dateRange: undefined });
  await expect(view.props.collectionMetadata).resolves.toMatchObject({ count: 80 });
});

it('redirects missing media even when the overlapping metadata read fails', async () => {
  loadPrimary.mockResolvedValueOnce(undefined);
  loadNearby.mockResolvedValueOnce(unknownMedia);
  loadMetadata.mockRejectedValueOnce(new Error('Metadata unavailable'));

  await expect(openCategory()).rejects.toThrow('Redirected to /');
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
  let resolveNearby!: (value: typeof validMedia) => void;
  jest.mocked(getMediaNearIdCached).mockReturnValueOnce(new Promise(resolve => {
    resolveNearby = resolve;
  }));
  loadMetadata.mockResolvedValueOnce({ count: 25, dateRange: undefined });

  const page = MediaCameraPage({ params: Promise.resolve({
    photoId: 'selected', make: 'sony-corporation', model: 'alpha-7',
  }) });
  await Promise.resolve();
  expect(loadMetadata).toHaveBeenCalledWith({
    camera: { make: 'sony-corporation', model: 'alpha-7' },
  });
  resolveNearby({ ...validMedia, photo: { ...photo, ...camera } });

  const view = await page;
  expect(view.props.camera).toEqual(camera);
  await expect(view.props.collectionMetadata).resolves.toMatchObject({ count: 25 });
  expect(loadMetadata).toHaveBeenCalledTimes(1);
});

it('uses canonical lens counts when a stale route omits the actual lens make', async () => {
  const lens = { make: 'SIGMA', model: '30mm F1.4' };
  jest.mocked(getMediaNearIdCached).mockResolvedValueOnce({
    ...validMedia, photo: { ...photo, lensMake: lens.make, lensModel: lens.model },
  });
  loadMetadata.mockRejectedValueOnce(new Error('Old collection unavailable'))
    .mockResolvedValueOnce({ count: 17, dateRange: undefined });

  const view = await MediaLensPage({ params: Promise.resolve({
    photoId: 'selected', make: '-', model: '30mm-f1.4',
  }) });
  expect(view.props.lens).toEqual(lens);
  await expect(view.props.collectionMetadata).resolves.toMatchObject({ count: 17 });
  expect(loadMetadata.mock.calls).toEqual([
    [{ lens: { make: undefined, model: '30mm-f1.4' } }], [{ lens }],
  ]);
});

import { selectOrderedSortAction, selectShuffleAction, rotateShuffleSeedAction } from '@/media/sort/shuffle-actions';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { setMediaSortPreferenceAction } from '@/auth/actions';
import { getEffectiveMediaSortOptions } from '@/media/sort/preference';

jest.mock('next/headers', () => ({
  cookies: jest.fn(),
  headers: jest.fn(),
}));
jest.mock('next/navigation', () => ({ redirect: jest.fn() }));
jest.mock('next/server', () => ({ after: jest.fn(), connection: jest.fn(async () => {}) }));
jest.mock('../src/auth/server', () => ({ auth: jest.fn(async () => null) }));
jest.mock('../src/auth/actions', () => ({ setMediaSortPreferenceAction: jest.fn(async () => {}) }));
jest.mock('../src/app/path', () => ({
  PARAM_SORT_TYPE_SHUFFLE: 'shuffle',
  PARAM_SORT_TYPE_UPLOADED_AT: 'uploaded-at',
  PARAM_SORT_ORDER_DESCENDING: 'descending',
  PARAM_SORT_ORDER_ASCENDING: 'ascending',
}));
jest.mock('../src/app/config', () => ({
  USER_DEFAULT_SORT_BY: 'createdAt',
  USER_DEFAULT_SORT_OPTIONS: { sortBy: 'createdAt', sortWithPriority: false },
}));

it('replaces the seed before redirecting back into Shuffle', async () => {
  const cookiesSet = jest.fn();
  jest.mocked(cookies).mockResolvedValue({ get: jest.fn(), set: cookiesSet } as unknown as Awaited<ReturnType<typeof cookies>>);
  jest.mocked(headers).mockResolvedValue(new Headers({ origin: 'https://media.example' }));
  await rotateShuffleSeedAction();
  await selectShuffleAction('/full/shuffle');

  expect(cookiesSet).toHaveBeenCalledTimes(5);
  const shuffleSeeds = cookiesSet.mock.calls.filter(([name]) => name === 'media-shuffle-seed');
  expect(shuffleSeeds).toHaveLength(2);
  expect(cookiesSet).toHaveBeenCalledWith('media-shuffle-seed', expect.stringMatching(/^[0-9a-f]{32}$/),
    { httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
  expect(shuffleSeeds[0][1]).not.toBe(shuffleSeeds[1][1]);
  expect(cookiesSet.mock.invocationCallOrder[4]).toBeLessThan(jest.mocked(redirect).mock.invocationCallOrder[0]);
  expect(redirect).toHaveBeenCalledWith('/full/shuffle');

  await expect(selectShuffleAction('/other')).rejects.toThrow('Invalid Shuffle route');
  expect(cookiesSet).toHaveBeenCalledTimes(5);
});

it('persists the selected ordered sort and redirects to the clean feed', async () => {
  const cookiesSet = jest.fn();
  jest.mocked(cookies).mockResolvedValue({ set: cookiesSet } as unknown as Awaited<ReturnType<typeof cookies>>);
  jest.mocked(headers).mockResolvedValue(new Headers({ origin: 'https://media.example' }));
  await selectOrderedSortAction('/grid/uploaded-at/ascending');
  expect(cookiesSet).toHaveBeenCalledTimes(1);
  expect(cookiesSet).toHaveBeenCalledWith('media-sort', 'createdAtAsc', expect.objectContaining({ httpOnly: true }));
  expect(setMediaSortPreferenceAction).toHaveBeenLastCalledWith('createdAtAsc');
  expect(redirect).toHaveBeenLastCalledWith('/grid');
  jest.mocked(cookies).mockResolvedValue({
    get: () => ({ value: cookiesSet.mock.calls[0][1] }),
  } as unknown as Awaited<ReturnType<typeof cookies>>);
  await expect(getEffectiveMediaSortOptions()).resolves.toEqual({
    sortBy: 'createdAtAsc', sortWithPriority: false,
  });
  await expect(selectOrderedSortAction('/outside/uploaded-at/ascending')).rejects.toThrow('Invalid ordered sort route');
});

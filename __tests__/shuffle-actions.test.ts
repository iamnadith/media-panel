import { selectShuffleAction, rotateShuffleSeedAction } from '@/media/sort/shuffle-actions';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';

jest.mock('next/headers', () => ({
  cookies: jest.fn(),
  headers: jest.fn(),
}));
jest.mock('next/navigation', () => ({ redirect: jest.fn() }));
jest.mock('../src/app/path', () => ({
  PARAM_SORT_TYPE_SHUFFLE: 'shuffle',
  PARAM_SORT_TYPE_UPLOADED_AT: 'uploaded-at',
  PARAM_SORT_ORDER_DESCENDING: 'descending',
}));
jest.mock('../src/app/config', () => ({ USER_DEFAULT_SORT_BY: 'createdAt' }));

it('replaces the seed before redirecting back into Shuffle', async () => {
  const cookiesSet = jest.fn();
  jest.mocked(cookies).mockResolvedValue({ set: cookiesSet } as unknown as Awaited<ReturnType<typeof cookies>>);
  jest.mocked(headers).mockResolvedValue(new Headers({ origin: 'https://media.example' }));
  await rotateShuffleSeedAction();
  await selectShuffleAction('/full/shuffle/descending');

  expect(cookiesSet).toHaveBeenCalledTimes(2);
  expect(cookiesSet).toHaveBeenLastCalledWith('media-shuffle-seed', expect.stringMatching(/^[0-9a-f]{32}$/),
    { httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
  expect(cookiesSet.mock.calls[0][1]).not.toBe(cookiesSet.mock.calls[1][1]);
  expect(cookiesSet.mock.invocationCallOrder[1]).toBeLessThan(jest.mocked(redirect).mock.invocationCallOrder[0]);
  expect(redirect).toHaveBeenCalledWith('/full/shuffle/descending');

  await expect(selectShuffleAction('/other')).rejects.toThrow('Invalid Shuffle route');
  expect(cookiesSet).toHaveBeenCalledTimes(2);
});

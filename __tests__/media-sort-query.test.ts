import { findUserSessionStateById, getUserMediaSortBy } from '@/auth/users';

const mockQuery = jest.fn();
jest.mock('../src/platforms/postgres', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
  withPostgresTransaction: jest.fn(),
}));

beforeEach(() => mockQuery.mockReset());

it.each(['createdAtAsc', null])('loads sort %s with the session row', async sortBy => {
  mockQuery.mockResolvedValue({ rows: [{
    id: 'account-id', media_sort_by: sortBy,
    wide_grid_enabled: true, video_preview_mode: 'off',
  }] });

  await expect(findUserSessionStateById('account-id')).resolves.toMatchObject({
    id: 'account-id', mediaSortBy: sortBy,
    mediaDisplayPreferences: { wideGridEnabled: true, videoPreviewMode: 'off' },
  });
  expect(mockQuery).toHaveBeenCalledTimes(1);
  expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('media_sort_by,'), ['account-id']);
});

it('keeps the saved sort when an older schema lacks display preferences', async () => {
  mockQuery
    .mockRejectedValueOnce({ code: '42703', message: 'column "wide_grid_enabled" does not exist' })
    .mockResolvedValueOnce({ rows: [{ id: 'account-id', media_sort_by: 'shuffle' }] });

  await expect(findUserSessionStateById('account-id')).resolves.toMatchObject({
    mediaSortBy: 'shuffle', mediaDisplayPreferences: undefined,
  });
  expect(mockQuery).toHaveBeenCalledTimes(2);
  expect(mockQuery.mock.calls[1][0]).not.toContain('wide_grid_enabled');
});

it('keeps session reads available on an older preference schema', async () => {
  mockQuery
    .mockRejectedValueOnce({ code: '42703', message: 'column "media_sort_by" does not exist' })
    .mockResolvedValueOnce({ rows: [{ id: 'account-id', status: 'active' }] });

  await expect(findUserSessionStateById('account-id')).resolves.toMatchObject({
    id: 'account-id', status: 'active', mediaSortBy: undefined,
  });
  expect(mockQuery).toHaveBeenCalledTimes(2);
  expect(mockQuery.mock.calls[1][0]).not.toContain('media_sort_by');
});

it('reads the stored sort without fetching the account or changing its schema', async () => {
  mockQuery.mockResolvedValue({ rows: [{ media_sort_by: 'createdAtAsc' }] });

  await expect(getUserMediaSortBy('account-id')).resolves.toBe('createdAtAsc');
  expect(mockQuery).toHaveBeenCalledTimes(1);
  expect(mockQuery).toHaveBeenCalledWith(
    expect.stringContaining('SELECT media_sort_by FROM auth_users'), ['account-id'],
  );
});

it('adds the preference through the existing setup path on an older schema', async () => {
  mockQuery.mockRejectedValueOnce({ code: '42703' })
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ media_sort_by: null }] });

  await expect(getUserMediaSortBy('account-id')).resolves.toBeNull();
  expect(mockQuery).toHaveBeenCalledTimes(3);
  expect(mockQuery.mock.calls[1][0]).toContain('ADD COLUMN IF NOT EXISTS media_sort_by');
  expect(mockQuery.mock.calls[2]).toEqual(mockQuery.mock.calls[0]);
});

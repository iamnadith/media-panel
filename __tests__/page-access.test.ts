jest.mock('server-only', () => ({}));
const mockQuery = jest.fn();
const mockHasAdmin = jest.fn();
jest.mock('../src/platforms/postgres', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));
jest.mock('../src/auth/users', () => ({
  ACTIVE_SUPERADMIN_EXISTS_SQL: 'EXISTS (SELECT 1 FROM auth_users)',
  hasActiveSuperAdmin: () => mockHasAdmin(),
}));

let access: typeof import('../src/auth/site-access');
beforeEach(async () => {
  jest.resetModules();
  mockQuery.mockReset();
  mockHasAdmin.mockReset();
  access = await import('../src/auth/site-access');
});

it('shares one cold read and checks setup again when the policy is cached', async () => {
  mockQuery.mockResolvedValueOnce({ rows: [{
    installed: true,
    settings: { siteVisibility: 'private', newRegistrationsEnabled: 'false' },
  }] });
  const [first, second] = await Promise.all([
    access.getPageAccessForAuthorization(),
    access.getPageAccessForAuthorization(),
  ]);
  expect(first).toEqual(second);
  expect(first).toMatchObject({
    hasActiveSuperAdmin: true,
    siteAccess: { siteVisibility: 'private', newRegistrationsEnabled: false },
  });
  expect(mockQuery).toHaveBeenCalledTimes(1);

  mockHasAdmin.mockResolvedValueOnce(true);
  await expect(Promise.all(Array.from({ length: 12 }, () => access.getPageAccessForAuthorization())))
    .resolves.toEqual(Array(12).fill(first));
  expect(mockHasAdmin).toHaveBeenCalledTimes(1);
  expect(mockQuery).toHaveBeenCalledTimes(1);

  mockHasAdmin.mockResolvedValueOnce(false);
  await expect(access.getPageAccessForAuthorization()).resolves.toMatchObject({ hasActiveSuperAdmin: false });
  expect(mockHasAdmin).toHaveBeenCalledTimes(2);
});

it('checks setup when the combined read finds a missing table', async () => {
  mockQuery.mockRejectedValueOnce({ code: '42P01' });
  mockHasAdmin.mockResolvedValueOnce(false);
  await expect(access.getPageAccessForAuthorization()).resolves.toMatchObject({
    hasActiveSuperAdmin: false,
  });
  expect(mockHasAdmin).toHaveBeenCalledTimes(1);
  expect(mockQuery).toHaveBeenCalledTimes(1);
});

it('keeps the site private if the policy lookup fails', async () => {
  mockQuery.mockRejectedValue(new Error('Database unavailable'));
  mockHasAdmin.mockResolvedValueOnce(true);
  await expect(access.getPageAccessForAuthorization()).resolves.toMatchObject({
    hasActiveSuperAdmin: true,
    siteAccess: { siteVisibility: 'private', newRegistrationsEnabled: false },
  });
  expect(mockHasAdmin).toHaveBeenCalledTimes(1);
});

it('retains an admin save when an older policy read finishes afterward', async () => {
  let finish!: (result: unknown) => void;
  mockQuery.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
    .mockResolvedValue({ rows: [] });
  const pending = access.getPageAccessForAuthorization();
  const updated = {
    siteVisibility: 'private', newRegistrationsEnabled: false,
    loginVerificationRequired: true,
  } as const;
  await access.saveSiteAccessSettings(updated);
  finish({ rows: [{ installed: true, settings: { siteVisibility: 'public' } }] });
  await expect(pending).resolves.toMatchObject({ siteAccess: updated });
  await expect(access.getSiteAccessSettings()).resolves.toEqual(updated);
});

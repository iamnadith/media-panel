import MediaEmptyState from '@/media/MediaEmptyState';
import { auth } from '@/auth/server';
import { getAppText } from '@/i18n/state/server';

let mockIsReady = true;
const mockLoadDiagnostics = jest.fn();

jest.mock('../src/app/config', () => ({
  get IS_APP_READY() { return mockIsReady; },
}));
jest.mock('../src/auth/server', () => ({ auth: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));
jest.mock('../src/i18n/state/server', () => ({ getAppText: jest.fn() }));
jest.mock('../src/app/path', () => ({ PATH_ADMIN_CONFIGURATION: '/admin/configuration' }));
jest.mock('../src/admin/SignInOrUploadClient', () => () => null);
jest.mock('../src/admin/config/AdminAppConfiguration', () => {
  mockLoadDiagnostics();
  return { __esModule: true, default: () => null };
});

it('loads installation diagnostics only for a manager when setup is incomplete', async () => {
  const mockAuth = jest.mocked(auth as () => Promise<unknown>);
  const manager = { user: { role: 'superadmin' } };
  jest.mocked(getAppText).mockResolvedValue({
    onboarding: { setupComplete: 'Done', setupIncomplete: 'Pending' },
  } as Awaited<ReturnType<typeof getAppText>>);
  mockAuth.mockResolvedValue(manager);
  await MediaEmptyState();
  expect(mockLoadDiagnostics).not.toHaveBeenCalled();

  mockIsReady = false;
  mockAuth.mockResolvedValue(null);
  await MediaEmptyState();
  expect(mockLoadDiagnostics).not.toHaveBeenCalled();

  mockAuth.mockResolvedValue(manager);
  await MediaEmptyState();
  expect(mockLoadDiagnostics).toHaveBeenCalledTimes(1);
});

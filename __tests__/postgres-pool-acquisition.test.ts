import { query } from '@/platforms/postgres';

const mockConnect = jest.fn();
const mockQuery = jest.fn();
const mockRelease = jest.fn();

jest.mock('pg', () => ({
  Pool: jest.fn(() => ({ connect: () => mockConnect(), on: jest.fn() })),
}));
jest.mock('../src/app/config', () => ({
  ACTIVE_POSTGRES_URL: 'postgresql://example.invalid:6543/db',
  POSTGRES_PROVIDER: 'supabase',
  POSTGRES_SSL_ENABLED: true,
}));

const authTimeout = Object.assign(new Error('(EAUTHTIMEOUT) timeout while waiting for message'), {
  code: '08006',
});
const client = { query: mockQuery, release: mockRelease };

beforeEach(() => {
  mockConnect.mockReset();
  mockQuery.mockReset();
  mockRelease.mockReset();
});

it('reconnects once after a pooler authentication timeout before submitting SQL', async () => {
  const result = { rows: [{ count: 1 }] };
  mockConnect.mockRejectedValueOnce(authTimeout).mockResolvedValueOnce(client);
  mockQuery.mockResolvedValueOnce(result);

  await expect(query('SELECT 1')).resolves.toBe(result);
  expect(mockConnect).toHaveBeenCalledTimes(2);
  expect(mockQuery).toHaveBeenCalledTimes(1);
  expect(mockRelease).toHaveBeenCalledTimes(1);
});

it('surfaces a repeated pooler timeout without submitting SQL', async () => {
  mockConnect.mockRejectedValue(authTimeout);
  await expect(query('SELECT 1')).rejects.toBe(authTimeout);
  expect(mockConnect).toHaveBeenCalledTimes(2);
  expect(mockQuery).not.toHaveBeenCalled();
});

it('propagates credential and statement failures without reconnecting', async () => {
  const invalidCredentials = Object.assign(new Error('Invalid credentials'), { code: '28P01' });
  mockConnect.mockRejectedValueOnce(invalidCredentials);
  await expect(query('SELECT 1')).rejects.toBe(invalidCredentials);
  expect(mockConnect).toHaveBeenCalledTimes(1);

  mockConnect.mockResolvedValueOnce(client);
  mockQuery.mockRejectedValueOnce(authTimeout);
  await expect(query('SELECT 1')).rejects.toBe(authTimeout);
  expect(mockConnect).toHaveBeenCalledTimes(2);
  expect(mockQuery).toHaveBeenCalledTimes(1);
  expect(mockRelease).toHaveBeenCalledTimes(1);
});

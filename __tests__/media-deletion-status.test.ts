jest.mock('server-only', () => ({}));
jest.mock('../src/platforms/postgres', () => ({ query: jest.fn() }));
jest.mock('../src/platforms/storage', () => ({
  getFileNamePartsFromStorageUrl: jest.fn(),
}));

import { query } from '../src/platforms/postgres';
import { getMediaDeletionQueueStatuses } from '../src/media/deletion';

const mockQuery = query as jest.MockedFunction<typeof query>;

describe('media deletion status resolution', () => {
  beforeEach(() => mockQuery.mockReset());

  it(
    'uses explicit completion evidence for missing queue rows',
    async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never)
        .mockResolvedValueOnce({
          rows: [
            {
              media_id: 'queued',
              title: 'Queued file',
              status: 'processing',
              error_message: null,
              media_exists: false,
            },
            {
              media_id: 'done',
              title: null,
              status: null,
              error_message: null,
              media_exists: false,
            },
            {
              media_id: 'uncertain',
              title: null,
              status: null,
              error_message: null,
              media_exists: false,
            },
          ],
          rowCount: 3,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ activity_log: 'backend_activity_log' }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({
          rows: [{ media_id: 'done' }],
          rowCount: 1,
        } as never);

      await expect(getMediaDeletionQueueStatuses([
        'queued', 'done', 'uncertain',
      ])).resolves.toEqual([
        {
          media_id: 'queued',
          title: 'Queued file',
          status: 'processing',
          error_message: null,
        },
        {
          media_id: 'done',
          title: null,
          status: 'completed',
          error_message: null,
        },
        {
          media_id: 'uncertain',
          title: null,
          status: 'unknown',
          error_message: null,
        },
      ]);
    });

  it(
    'does not complete an item with a missing queue row',
    async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [{
            media_id: 'orphan',
            title: null,
            status: null,
            error_message: null,
            media_exists: true,
          }],
          rowCount: 1,
        } as never)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 } as never);

      await expect(getMediaDeletionQueueStatuses(['orphan'])).resolves.toEqual([
        {
          media_id: 'orphan',
          title: null,
          status: 'not_queued',
          error_message:
          'The media is still present, but its deletion job is missing.',
        },
      ]);
      expect(mockQuery).toHaveBeenCalledTimes(2);
    });
});

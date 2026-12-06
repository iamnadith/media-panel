describe('completed deletion feed state', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it('filters a completed ID from initial media cards', () => {
    sessionStorage.setItem(
      'media-panel:completed-deletions',
      JSON.stringify(['removed']),
    );

    jest.isolateModules(() => {
      const {
        filterDeletedMedia,
        getDeletedMediaSnapshot,
      } = require('../src/media/deletion-feed-sync');
      const initialCards = [{ id: 'kept-a' }, { id: 'removed' }, { id: 'kept-b' }];
      expect(filterDeletedMedia(initialCards, getDeletedMediaSnapshot()))
        .toEqual([{ id: 'kept-a' }, { id: 'kept-b' }]);
    });
  });

  it('keeps a late completion notification after the feed remounts', () => {
    let notificationCount = 0;
    jest.isolateModules(() => {
      const { markMediaDeletionCompleted, subscribeToDeletedMedia } =
        require('../src/media/deletion-feed-sync');
      const unsubscribe = subscribeToDeletedMedia(() => notificationCount++);
      markMediaDeletionCompleted('removed-later');
      unsubscribe();
    });

    jest.isolateModules(() => {
      const {
        filterDeletedMedia,
        getDeletedMediaSnapshot,
      } = require('../src/media/deletion-feed-sync');
      const remountedCards = [{ id: 'removed-later' }, { id: 'still-here' }];
      expect(filterDeletedMedia(remountedCards, getDeletedMediaSnapshot()))
        .toEqual([{ id: 'still-here' }]);
    });
    expect(notificationCount).toBe(1);
  });

  it('reuses both clean and filtered page objects as the feed appends batches', () => {
    jest.isolateModules(() => {
      const { createDeletedMediaPageFilter } = require('../src/media/deletion-feed-sync') as
        typeof import('../src/media/deletion-feed-sync');
      const deletedIds = new Set(['removed']);
      const membership = jest.spyOn(deletedIds, 'has');
      const clean = { photos: [{ id: 'a' }], hasMore: true, shuffleAfterId: 'a' };
      const readPage = createDeletedMediaPageFilter<
        Omit<typeof clean, 'shuffleAfterId'> & { shuffleAfterId?: string }
      >(deletedIds);
      const affected = {
        photos: [{ id: 'b' }, { id: 'removed' }], hasMore: true, shuffleAfterId: 'removed',
      };
      const first = [clean, affected].map(readPage);
      const nextBatch = { photos: [{ id: 'c' }], hasMore: false };
      membership.mockClear();
      const appended = [clean, affected, nextBatch].map(readPage);
      expect(membership.mock.calls).toEqual([['c']]);
      expect(first[0]).toBe(clean);
      expect(first[1].photos).toEqual([{ id: 'b' }]);
      expect(first[1].shuffleAfterId).toBe('removed');
      expect(affected.photos).toHaveLength(2);
      expect(appended[0]).toBe(first[0]);
      expect(appended[1]).toBe(first[1]);
      expect(appended[2]).toBe(nextBatch);
    });
  });
});

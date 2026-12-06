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
});

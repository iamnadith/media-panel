'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { ensureLegacyHistoryTracking, subscribeToHistoryEntryChanges } from '@/utility/back-navigation';
import type { SortBy } from '.';

const FEED_SORT_COMMITTED = 'media-feed-sort-committed';

const subscribe = (notify: () => void) => {
  ensureLegacyHistoryTracking();
  const unsubscribe = subscribeToHistoryEntryChanges(notify);
  window.addEventListener(FEED_SORT_COMMITTED, notify);
  return () => {
    unsubscribe();
    window.removeEventListener(FEED_SORT_COMMITTED, notify);
  };
};

const getSortQuery = () => {
  const { pathname, search } = window.location;
  if (pathname === '/' || pathname === '/grid' || pathname === '/full') {
    return document.querySelector('[data-page-content] [data-media-feed-sort]')
      ?.getAttribute('data-media-feed-sort') ?? null;
  }
  return new URLSearchParams(search).get('sort');
};

export function useReportMediaFeedSort(sortBy: SortBy) {
  useEffect(() => {
    window.dispatchEvent(new Event(FEED_SORT_COMMITTED));
    return () => { window.dispatchEvent(new Event(FEED_SORT_COMMITTED)); };
  }, [sortBy]);
}

export default function useMediaSortQuery() {
  return useSyncExternalStore(subscribe, getSortQuery, () => null);
}

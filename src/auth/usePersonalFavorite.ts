'use client';

import { useCallback, useState } from 'react';
import useSWR from 'swr';
import { useAppState } from '@/app/AppState';
import {
  getPersonalFavoriteIdsAction,
  togglePersonalFavoriteAction,
} from './actions';

const PERSONAL_FAVORITES_KEY = 'PERSONAL_FAVORITES';

const updateFavoriteIds = (
  ids: string[] | undefined,
  mediaId: string,
  isFavorite: boolean,
) => isFavorite
  ? Array.from(new Set([mediaId, ...(ids ?? [])]))
  : (ids ?? []).filter(id => id !== mediaId);

export default function usePersonalFavorite(mediaId?: string) {
  const { isUserSignedIn, userEmail } = useAppState();
  const [isMutating, setIsMutating] = useState(false);
  const { data, isLoading, mutate } = useSWR(
    isUserSignedIn
      ? [PERSONAL_FAVORITES_KEY, userEmail]
      : null,
    () => getPersonalFavoriteIdsAction(),
  );
  const isFavorite = Boolean(mediaId && data?.includes(mediaId));

  const toggle = useCallback(async () => {
    if (!mediaId || !isUserSignedIn || isMutating) { return; }
    setIsMutating(true);
    try {
      await mutate(async (currentIds?: string[]) => {
        const nextIsFavorite = await togglePersonalFavoriteAction(mediaId);
        return updateFavoriteIds(currentIds, mediaId, nextIsFavorite);
      }, {
        optimisticData: (currentIds?: string[]) => updateFavoriteIds(
          currentIds,
          mediaId,
          !isFavorite,
        ),
        rollbackOnError: true,
        revalidate: false,
      });
    } finally {
      setIsMutating(false);
    }
  }, [isFavorite, isMutating, isUserSignedIn, mediaId, mutate]);

  return {
    isFavorite,
    isLoading: Boolean(isLoading || isMutating),
    isReady: data !== undefined,
    isUserSignedIn: Boolean(isUserSignedIn),
    toggle,
  };
}

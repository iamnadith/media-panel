import { cookies } from 'next/headers';
import { cache } from 'react';
import { getShuffleCatalogIds } from '../query';
import type { SortBy } from '.';
import { getShuffleHistoryCookie, getShuffleSeed, SHUFFLE_OWNER_COOKIE } from './shuffle';
import { getRecentShuffleSeeds, scheduleMixedShuffleSeed } from './shuffle-mixing';

export const getShuffleFeedSeed = cache(async (sortBy: SortBy) => {
  const seed = await getShuffleSeed(sortBy);
  if (!seed) { return undefined; }
  const store = await cookies();
  const ownerCookie = store.get(SHUFFLE_OWNER_COOKIE)?.value;
  const owner = ownerCookie && /^[a-f0-9]{24}$/.test(ownerCookie) ? ownerCookie : undefined;
  const history = getRecentShuffleSeeds(seed, store.get(getShuffleHistoryCookie(owner))?.value);
  scheduleMixedShuffleSeed(history, owner, getShuffleCatalogIds);
  return seed;
});

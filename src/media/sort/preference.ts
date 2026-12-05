import { USER_DEFAULT_SORT_OPTIONS } from '@/app/config';
import { getMediaSortPreferenceAction } from '@/auth/actions';
import { connection } from 'next/server';
import { cookies } from 'next/headers';
import { MEDIA_SORT_COOKIE, SORT_BY_OPTIONS } from '.';

/** Resolve the saved account sort before the first server-rendered feed page. */
export const getEffectiveMediaSortOptions = async ():
  Promise<typeof USER_DEFAULT_SORT_OPTIONS> => {
  // Account feeds are rendered on request while their data can stay cached.
  await connection();
  const selected = (await cookies()).get(MEDIA_SORT_COOKIE)?.value;
  const browserSort = SORT_BY_OPTIONS.find(({ sortBy }) => sortBy === selected)?.sortBy;
  if (browserSort) { return { ...USER_DEFAULT_SORT_OPTIONS, sortBy: browserSort }; }
  const sortBy = await getMediaSortPreferenceAction().catch(() => null);
  return sortBy
    ? { ...USER_DEFAULT_SORT_OPTIONS, sortBy }
    : USER_DEFAULT_SORT_OPTIONS;
};

import { USER_DEFAULT_SORT_OPTIONS } from '@/app/config';
import { getMediaSortPreferenceAction } from '@/auth/actions';
import { connection } from 'next/server';

/** Resolve the saved account sort before the first server-rendered feed page. */
export const getEffectiveMediaSortOptions = async ():
  Promise<typeof USER_DEFAULT_SORT_OPTIONS> => {
  // Account feeds are rendered on request while their data can stay cached.
  await connection();
  const sortBy = await getMediaSortPreferenceAction().catch(() => null);
  return sortBy
    ? { ...USER_DEFAULT_SORT_OPTIONS, sortBy }
    : USER_DEFAULT_SORT_OPTIONS;
};

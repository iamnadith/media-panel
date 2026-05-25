import { getMedia } from '@/media/query';
import {
  getMediaMetaCached,
  getMediaInNeedOfUpdateCountCached,
} from '@/media/cache';
import AdminMediaClient from '@/admin/AdminMediaClient';
import { cookies } from 'next/headers';
import { TIMEZONE_COOKIE_NAME } from '@/utility/timezone';
import { AI_CONTENT_GENERATION_ENABLED } from '@/app/config';

export const maxDuration = 60;

const INFINITE_SCROLL_INITIAL_ADMIN_MEDIA = 25;
const INFINITE_SCROLL_MULTIPLE_ADMIN_MEDIA = 50;

export default async function AdminMediaPage() {
  const timezone = (await cookies()).get(TIMEZONE_COOKIE_NAME)?.value;

  const [
    photos,
    photosCount,
    photosCountNeedsSync,
  ] = await Promise.all([
    getMedia({
      hidden: 'include',
      sortBy: 'createdAt',
      limit: INFINITE_SCROLL_INITIAL_ADMIN_MEDIA,
      includeMissingStorageStatus: true,
    }).catch(() => []),
    getMediaMetaCached({ hidden: 'include'})
      .then(({ count }) => count)
      .catch(() => 0),
    getMediaInNeedOfUpdateCountCached()
      .catch(() => 0),
  ]);

  return (
    <AdminMediaClient {...{
      photos,
      photosCount,
      photosCountNeedsSync,
      hasAiTextGeneration: AI_CONTENT_GENERATION_ENABLED,
      infiniteScrollInitial: INFINITE_SCROLL_INITIAL_ADMIN_MEDIA,
      infiniteScrollMultiple: INFINITE_SCROLL_MULTIPLE_ADMIN_MEDIA,
      timezone,
    }} />
  );
}


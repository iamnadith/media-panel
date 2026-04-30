import { getStorageUploadUrlsNoStore } from '@/platforms/storage/cache';
import { getMedia, getMediaInNeedOfUpdateCount } from '@/media/query';
import { getMediaMetaCached, getUniqueTagsCached } from '@/media/cache';
import AdminMediaClient from '@/admin/AdminMediaClient';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { TIMEZONE_COOKIE_NAME } from '@/utility/timezone';
import {
  AI_CONTENT_GENERATION_ENABLED,
  PRESERVE_ORIGINAL_UPLOADS,
} from '@/app/config';
import { getAlbumsWithMeta } from '@/album/query';

export const maxDuration = 60;

const INFINITE_SCROLL_INITIAL_ADMIN_MEDIA = 25;
const INFINITE_SCROLL_MULTIPLE_ADMIN_MEDIA = 50;

export default async function AdminMediaPage() {
  const timezone = (await cookies()).get(TIMEZONE_COOKIE_NAME)?.value;

  const [
    photos,
    photosCount,
    photosCountNeedsSync,
    pendingUploadUrls,
    uniqueAlbums,
    uniqueTags,
  ] = await Promise.all([
    getMedia({
      hidden: 'include',
      sortBy: 'createdAt',
      limit: INFINITE_SCROLL_INITIAL_ADMIN_MEDIA,
    }).catch(() => []),
    getMediaMetaCached({ hidden: 'include'})
      .then(({ count }) => count)
      .catch(() => 0),
    getMediaInNeedOfUpdateCount()
      .catch(() => 0),
    getStorageUploadUrlsNoStore()
      .catch(() => []),
    getAlbumsWithMeta()
      .catch(() => []),
    getUniqueTagsCached()
      .catch(() => []),
  ]);

  return (
    <AdminMediaClient {...{
      photos,
      photosCount,
      photosCountNeedsSync,
      shouldResize: !PRESERVE_ORIGINAL_UPLOADS,
      hasAiTextGeneration: AI_CONTENT_GENERATION_ENABLED,
      onLastUpload: async () => {
        'use server';
        // Update upload count in admin nav
        revalidatePath('/admin', 'layout');
      },
      pendingUploadUrls,
      uniqueAlbums,
      uniqueTags,
      infiniteScrollInitial: INFINITE_SCROLL_INITIAL_ADMIN_MEDIA,
      infiniteScrollMultiple: INFINITE_SCROLL_MULTIPLE_ADMIN_MEDIA,
      timezone,
    }} />
  );
}


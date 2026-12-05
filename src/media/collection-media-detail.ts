import { PATH_ROOT } from '@/app/path';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import type { MediaQueryOptions } from '@/db';
import { RELATED_GRID_MEDIA_TO_SHOW, type Media } from '.';
import { getMediaDetailPrimary, getMediaNearIdCached, type getMediaMetaCached } from './cache';

export const getCollectionDetailPrimary = cache(async (
  photoId: string, hidden: 'exclude' | 'only' | 'include' = 'exclude',
) => {
  const photo = await getMediaDetailPrimary(photoId, hidden !== 'exclude');
  return photo && (hidden === 'include' || Boolean(photo.hidden) === (hidden === 'only'))
    ? photo
    : undefined;
});

export const getCollectionDetailNavigation = (
  photoId: string,
  options: MediaQueryOptions,
  projection: 'full' | 'cards' = 'cards',
) => getMediaNearIdCached(
  photoId,
  { ...options, limit: (RELATED_GRID_MEDIA_TO_SHOW * 2) + 1 },
  () => getCollectionDetailPrimary(photoId, options.hidden ?? 'exclude'),
  projection,
);

export async function resolveCollectionMediaDetail(
  primary: Promise<Media | undefined>,
  nearby: ReturnType<typeof getMediaNearIdCached>,
  getMetadata: (photo: Media) => ReturnType<typeof getMediaMetaCached>,
) {
  // Keep related cards loading alongside the primary read. A missing item can
  // redirect safely even if the secondary query has already failed.
  void nearby.catch(() => undefined);
  const photo = await primary;
  if (!photo) { redirect(PATH_ROOT); }
  // The collection label depends on the media for camera and lens routes.
  // Start only the count that the header will use after the primary read.
  const collectionMetadata = getMetadata(photo);
  void collectionMetadata.catch(() => undefined);
  return { photo, photos: [photo], detailNavigation: nearby, collectionMetadata };
}

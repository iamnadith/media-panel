import { PATH_ROOT } from '@/app/path';
import { redirect } from 'next/navigation';
import { getMediaMetaCached } from './cache';
import MediaDetailPage from './MediaDetailPage';
import { MediaStringEntityHeader } from './MediaStringEntity';
import {
  getStringEntityDetailPrimary,
  getStringEntityKind,
  getStringEntityMediaNearIdCached,
  getStringEntityOptions,
  getStringEntityPath,
  type StringEntityRouteKey,
} from './stringEntityPage';

export default async function MediaStringEntityDetailPage({ photoId, entity, value }: {
  photoId: string
  entity: StringEntityRouteKey
  value: string
}) {
  const category = getStringEntityOptions(entity, value);
  const primary = getStringEntityDetailPrimary(photoId);
  const detailNavigation = getStringEntityMediaNearIdCached(photoId, entity, value);
  const collectionMetadata = getMediaMetaCached(category);
  // If the primary is missing, neither of these promises will reach a boundary.
  void detailNavigation.catch(() => undefined);
  void collectionMetadata.catch(() => undefined);
  const photo = await primary;
  if (!photo) { redirect(PATH_ROOT); }

  return <MediaDetailPage
    photo={photo}
    photos={[photo]}
    detailNavigation={detailNavigation}
    collectionMetadata={collectionMetadata}
    {...category}
    headerOverride={({ count, dateRange }, { photos, indexNumber }) =>
      <MediaStringEntityHeader
        kind={getStringEntityKind(entity)}
        value={value}
        path={getStringEntityPath(entity, value)}
        photos={photos}
        selectedMedia={photo}
        indexNumber={indexNumber}
        count={count}
        dateRange={dateRange}
        includeShareButton
        categoryProps={category}
      />
    }
  />;
}

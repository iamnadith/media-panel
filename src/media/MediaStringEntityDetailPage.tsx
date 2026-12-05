import { getMediaMetaCached } from './cache';
import { resolveCollectionMediaDetail } from './collection-media-detail';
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
  const detail = await resolveCollectionMediaDetail(
    getStringEntityDetailPrimary(photoId),
    getStringEntityMediaNearIdCached(photoId, entity, value),
    () => getMediaMetaCached(category),
  );

  return <MediaDetailPage
    {...detail}
    {...category}
    headerOverride={({ count, dateRange }, { photos, indexNumber }) =>
      <MediaStringEntityHeader
        kind={getStringEntityKind(entity)}
        value={value}
        path={getStringEntityPath(entity, value)}
        photos={photos}
        selectedMedia={detail.photo}
        indexNumber={indexNumber}
        count={count}
        dateRange={dateRange}
        includeShareButton
        categoryProps={category}
      />
    }
  />;
}

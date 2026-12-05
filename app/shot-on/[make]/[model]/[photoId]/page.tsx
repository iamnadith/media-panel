import {
  descriptionForMedia,
  titleForMedia,
} from '@/media';
import { Metadata } from 'next/types';
import {
  absolutePathForMedia,
  absolutePathForMediaImage,
} from '@/app/path';
import MediaDetailPage from '@/media/MediaDetailPage';
import {
  getCollectionDetailNavigation,
  getCollectionDetailPrimary,
  resolveCollectionMediaDetail,
} from '@/media/collection-media-detail';
import { getMediaMetaCached } from '@/media/cache';
import {
  MediaCameraProps,
  cameraFromMedia,
  formatCameraParams,
} from '@/camera';

export async function generateMetadata({
  params,
}: MediaCameraProps): Promise<Metadata> {
  const { photoId, make, model } = await params;

  const photo = await getCollectionDetailPrimary(photoId);

  if (!photo) { return {}; }

  const title = titleForMedia(photo);
  const description = descriptionForMedia(photo);
  const descriptionHtml = descriptionForMedia(photo, true);
  const images = absolutePathForMediaImage(photo);
  const url = absolutePathForMedia({
    photo,
    camera: cameraFromMedia(photo, { make, model }),
  });

  return {
    title,
    description: descriptionHtml,
    openGraph: {
      title,
      images,
      description,
      url,
    },
    twitter: {
      title,
      description,
      images,
      card: 'summary_large_image',
    },
  };
}

export default async function MediaCameraPage({
  params,
}: MediaCameraProps) {
  const { photoId, make, model } = await params;

  const routeCamera = formatCameraParams({ make, model });
  const detail =
    await resolveCollectionMediaDetail(
      getCollectionDetailPrimary(photoId),
      getCollectionDetailNavigation(photoId, { camera: routeCamera }, 'full'),
      getMediaMetaCached({ camera: routeCamera }),
      photo => {
        const camera = cameraFromMedia(photo, { make, model });
        const canonical = formatCameraParams(camera);
        if (canonical.make !== routeCamera.make || canonical.model !== routeCamera.model) {
          return getMediaMetaCached({ camera });
        }
      },
    );

  const camera = cameraFromMedia(detail.photo, { make, model });

  return (
    <MediaDetailPage {...{
      ...detail,
      camera,
    }} />
  );
}

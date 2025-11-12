import PhotoOGTile from '@/photo/PhotoOGTile';
import { absolutePathForPhoto } from '@/app/path';
import { Photo, titleForPhoto } from '.';
import { PhotoSetCategory } from '../category';
import ShareModal from '@/share/ShareModal';
import ImageWithFallback from '@/components/image/ImageWithFallback';
import { clsx } from 'clsx/lite';
import { getFileNamePartsFromStorageUrl } from '@/platforms/storage';

export default function PhotoShareModal(
  props: { photo: Photo } & PhotoSetCategory,
) {
  const { photo } = props;
  const derivedFileName = getFileNamePartsFromStorageUrl(photo.url).fileName;
  const titleRaw = titleForPhoto(photo) || derivedFileName;
  const titleUpper = titleRaw?.toLocaleUpperCase();
  const previewUrl = photo.previewUrl || undefined;
  const posterUrl = photo.posterUrl || undefined;
  return (
    <ShareModal
      title={titleUpper}
      pathShare={absolutePathForPhoto(props, true)}
      navigatorTitle={titleUpper || ''}
      socialText="Check out this photo"
    >
      {photo.mediaType === 'video' && (previewUrl || posterUrl)
        ? (
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <video
            src={previewUrl || photo.url}
            poster={posterUrl}
            className={clsx('w-full rounded-md', 'bg-black')}
            muted
            autoPlay
            loop
            playsInline
            controlsList="nodownload noplaybackrate"
            onContextMenu={(e) => e.preventDefault()}
          />
        )
        : (
          <PhotoOGTile {...props} />
        )}
    </ShareModal>
  );
}

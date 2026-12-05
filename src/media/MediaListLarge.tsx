import AnimateItems from '@/components/AnimateItems';
import { memo } from 'react';
import { Media } from '.';
import MediaLarge from './MediaLarge';
import { RevalidateMedia } from './InfiniteMediaScroll';
import { MEDIA_ENTRANCE_STAGGER_DELAY } from './media-entrance-animation';
import type { SortBy } from './sort';

export default memo(function MediaListLarge({
  photos,
  sortBy,
  shuffleSeed,
  animate = true,
  staticLayout = false,
  prioritizeInitialMedia = true,
  prefetchFirstMediaLinks,
  onLastMediaVisible,
  revalidateMedia,
}: {
  photos: Media[]
  sortBy?: SortBy
  shuffleSeed?: string
  animate?: boolean
  staticLayout?: boolean
  prioritizeInitialMedia?: boolean
  prefetchFirstMediaLinks?: boolean
  onLastMediaVisible?: () => void
  revalidateMedia?: RevalidateMedia
}) {
  const items = photos.map((photo, index) =>
    <MediaLarge
      key={photo.id}
      photo={photo}
      sortBy={sortBy}
      shuffleSeed={shuffleSeed}
      priority={prioritizeInitialMedia && index === 0}
      // Keep the first posters immediate. Remaining rows are promoted
      // when they approach the viewport in MediaLarge.
      initiallyLoadPreviewImage={prioritizeInitialMedia && index < 2}
      // The first item gets a head start. Later videos sign on playback
      // intent, so scrolling alone doesn't sign every file in range.
      preloadFullVideoDownload={prioritizeInitialMedia && index === 0}
      prefetch={prioritizeInitialMedia && index < 3 ? null : false}
      prefetchRelatedLinks={prefetchFirstMediaLinks && index === 0}
      revalidateMedia={revalidateMedia}
      shouldZoomOnFKeydown={false}
      onVisible={index === Math.max(0, photos.length - 8)
        ? onLastMediaVisible
        : undefined}
    />);

  // Appended batches have a stable static layout. Keep the initial batch's
  // wrappers mounted when history restoration changes its animation mode.
  if (staticLayout) {
    return <div className="space-y-1">
      {items.map(item => <div key={item.key}>{item}</div>)}
    </div>;
  }

  return (
    <AnimateItems
      className="space-y-1"
      type={animate ? 'scale' : 'none'}
      fade={false}
      duration={0.7}
      staggerDelay={MEDIA_ENTRANCE_STAGGER_DELAY}
      distanceOffset={0}
      staggerOnFirstLoadOnly={false}
      removeTransformAfterAnimation
      items={items}
      itemKeys={photos.map(photo => photo.id)}
    />
  );
});

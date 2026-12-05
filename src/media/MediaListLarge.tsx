import { memo, type CSSProperties } from 'react';
import { Media } from '.';
import MediaLarge from './MediaLarge';
import { RevalidateMedia } from './InfiniteMediaScroll';
import { MEDIA_ENTRANCE_STAGGER_DELAY } from './media-entrance-animation';
import type { SortBy } from './sort';
import { announceDetailNavigationStart } from './detail-navigation-status';

export default memo(function MediaListLarge({
  photos,
  sortBy,
  shuffleSeed,
  animate = true,
  prioritizeInitialMedia = true,
  prefetchFirstMediaLinks,
  onLastMediaVisible,
  revalidateMedia,
}: {
  photos: Media[]
  sortBy?: SortBy
  shuffleSeed?: string
  animate?: boolean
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
      onMediaNavigate={announceDetailNavigationStart}
      onVisible={index === Math.max(0, photos.length - 8)
        ? onLastMediaVisible
        : undefined}
    />);

  // Start the same scale entrance from the initial HTML, while the player
  // hydrates. Keep each wrapper mounted when Back settles the animation.
  return <div className="space-y-1">
    {items.map((item, index) => <div
      key={item.key}
      data-media-full-enter={animate ? '' : undefined}
      style={animate ? {
        '--media-full-enter-delay': `${index * MEDIA_ENTRANCE_STAGGER_DELAY}s`,
      } as CSSProperties : undefined}
    >{item}</div>)}
  </div>;
});

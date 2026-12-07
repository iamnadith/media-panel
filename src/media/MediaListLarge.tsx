import { memo, useEffect, useRef, type CSSProperties } from 'react';
import { Media } from '.';
import MediaLarge from './MediaLarge';
import { RevalidateMedia } from './InfiniteMediaScroll';
import { MEDIA_ENTRANCE_STAGGER_DELAY } from './media-entrance-animation';
import type { SortBy } from './sort';
import { announceDetailNavigationStart } from './detail-navigation-status';

const FULL_ENTRANCE_BEFORE_HYDRATION_COUNT = 3;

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
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!animate || !listRef.current ||
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { return; }
    const tiles = listRef.current.querySelectorAll<HTMLElement>(
      ':scope > [data-media-full-enter-pending]',
    );
    if (!tiles.length) { return; }
    const started = new Set<Element>();
    const observer = typeof IntersectionObserver === 'undefined'
      ? undefined
      : new IntersectionObserver(entries => {
        let index = 0;
        for (const { target, isIntersecting } of entries) {
          if (!isIntersecting || !(target instanceof HTMLElement)) { continue; }
          const delay = Math.min(index++, FULL_ENTRANCE_BEFORE_HYDRATION_COUNT - 1) *
            MEDIA_ENTRANCE_STAGGER_DELAY;
          target.style.setProperty('--media-full-enter-delay', `${delay}s`);
          start(target);
        }
      });
    function start(tile: Element) {
      if (!tile.hasAttribute('data-media-full-enter-pending')) { return; }
      started.add(tile);
      tile.removeAttribute('data-media-full-enter-pending');
      tile.setAttribute('data-media-full-enter', '');
      observer?.unobserve(tile);
    }
    tiles.forEach(tile => {
      if (observer) { observer.observe(tile); }
      else { start(tile); }
    });
    return () => {
      observer?.disconnect();
      started.forEach(tile => tile.removeAttribute('data-media-full-enter'));
    };
  }, [animate, photos]);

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

  // Start the first rows before hydration and animate the rest on arrival.
  // Keep each wrapper mounted when Back settles the animation.
  return <div ref={listRef} className="space-y-1">
    {items.map((item, index) => <div
      key={item.key}
      data-media-full-enter={animate && index < FULL_ENTRANCE_BEFORE_HYDRATION_COUNT
        ? '' : undefined}
      data-media-full-enter-pending={animate && index >= FULL_ENTRANCE_BEFORE_HYDRATION_COUNT
        ? '' : undefined}
      style={animate ? {
        '--media-full-enter-delay': `${index * MEDIA_ENTRANCE_STAGGER_DELAY}s`,
      } as CSSProperties : undefined}
    >{item}</div>)}
  </div>;
});

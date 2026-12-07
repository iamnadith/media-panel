'use client';

import AppGrid from '@/components/AppGrid';
import type { Media } from '.';
import MediaGrid from './MediaGrid';
import { MediaSetCategory } from '../category';
import type { SortBy } from './sort';

const EAGER_RELATED_POSTERS = 4;

export default function MediaDetailRelated({
  photos,
  selectedMedia,
  mainPlaybackMediaId,
  sortBy,
  shuffleSeed,
  query,
  ...categories
}: {
  photos: Media[]
  selectedMedia?: Media
  mainPlaybackMediaId: string
  sortBy?: SortBy
  shuffleSeed?: string
  query?: string
} & MediaSetCategory) {
  return <AppGrid contentMain={<MediaGrid
    photos={photos}
    selectedMedia={selectedMedia}
    sortBy={sortBy}
    shuffleSeed={shuffleSeed}
    query={query}
    {...categories}
    // Let the browser request the remaining posters as they approach its
    // viewport, even before the related section's client hooks mount.
    initialPosterCount={EAGER_RELATED_POSTERS}
    nativeLazyPosters
    autoplaySmartPreviews
    fixedSquareLayout
    mainPlaybackMediaId={mainPlaybackMediaId}
    // Give the nearest row a short head start. The shared queue limits
    // offscreen preparation and keeps those previews paused.
    previewPreloadAheadPx={320}
    preloadVideoAfterPoster
    prefetchInitialMediaLinks={false}
    sequenceVideoPreviewStartup
    animateOnFirstLoadOnly
  />} />;
}

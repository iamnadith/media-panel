'use client';

import AppGrid from '@/components/AppGrid';
import type { Media } from '.';
import MediaGrid from './MediaGrid';
import { MediaSetCategory } from '../category';
import type { SortBy } from './sort';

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
    // Start the small, fixed related set as soon as its HTML streams.
    // The hero retains the high-priority network slot.
    prioritizeInitialMedia
    autoplaySmartPreviews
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

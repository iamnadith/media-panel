'use client';

import AppGrid from '@/components/AppGrid';
import type { Media } from '.';
import MediaGrid from './MediaGrid';
import { MediaSetCategory } from '../category';
import type { SortBy } from './sort';

export default function MediaDetailRelated({
  photos,
  selectedMedia,
  sortBy,
  query,
  ...categories
}: {
  photos: Media[]
  selectedMedia?: Media
  sortBy?: SortBy
  query?: string
} & MediaSetCategory) {
  return <AppGrid contentMain={<MediaGrid
    photos={photos}
    selectedMedia={selectedMedia}
    sortBy={sortBy}
    query={query}
    {...categories}
    // Start the small, fixed related set as soon as its HTML streams.
    // The hero retains the high-priority network slot.
    prioritizeInitialMedia
    autoplaySmartPreviews
    suspendSmartPreviewsOnMainPlayback
    // Posters are mounted and prepared ahead of the viewport, while video
    // decoders are reserved for cards that are actually visible. This keeps
    // the main player responsive without delaying the related image grid.
    mountPreviewsOnlyWhenVisible
    prefetchInitialMediaLinks={false}
    sequenceVideoPreviewStartup
    animateOnFirstLoadOnly
  />} />;
}

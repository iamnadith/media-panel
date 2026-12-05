'use client';

import AppGrid from '@/components/AppGrid';
import { useEffect, useState } from 'react';
import type { Media } from '.';
import MediaGrid from './MediaGrid';
import { MediaSetCategory } from '../category';
import type { SortBy } from './sort';
import {
  announceDetailNavigationStart, DETAIL_NAVIGATION_GRACE_MS, DETAIL_NAVIGATION_START_EVENT,
} from './detail-navigation-status';

const EAGER_RELATED_POSTERS = 4;
const onRelatedMediaNavigate = () => announceDetailNavigationStart();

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
  const [leavingMediaId, setLeavingMediaId] = useState<string>();
  useEffect(() => {
    let resumeTimer: number | undefined;
    const onNavigationStart = () => {
      setLeavingMediaId(mainPlaybackMediaId);
      window.clearTimeout(resumeTimer);
      // If the navigation never commits, the same page can play previews again.
      resumeTimer = window.setTimeout(() => setLeavingMediaId(undefined), DETAIL_NAVIGATION_GRACE_MS);
    };
    window.addEventListener(DETAIL_NAVIGATION_START_EVENT, onNavigationStart);
    return () => {
      window.removeEventListener(DETAIL_NAVIGATION_START_EVENT, onNavigationStart);
      window.clearTimeout(resumeTimer);
    };
  }, [mainPlaybackMediaId]);

  return <AppGrid contentMain={<MediaGrid
    photos={photos}
    selectedMedia={selectedMedia}
    sortBy={sortBy}
    shuffleSeed={shuffleSeed}
    query={query}
    {...categories}
    // Seed the first posters in HTML. Later posters use the same viewport-first
    // queue as the grid and can overtake offscreen work during a scroll.
    initialPosterCount={EAGER_RELATED_POSTERS}
    pacePosterRequests
    pauseBackgroundPosters={leavingMediaId === mainPlaybackMediaId}
    autoplaySmartPreviews
    mainPlaybackMediaId={mainPlaybackMediaId}
    enableVideoPreviews={leavingMediaId !== mainPlaybackMediaId}
    onMediaNavigate={onRelatedMediaNavigate}
    // Give the nearest row a short head start. The shared queue limits
    // offscreen preparation and keeps those previews paused.
    previewPreloadAheadPx={320}
    preloadVideoAfterPoster
    prefetchInitialMediaLinks={false}
    sequenceVideoPreviewStartup
    animateOnFirstLoadOnly
  />} />;
}

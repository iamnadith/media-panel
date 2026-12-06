'use client';

import { Media } from '.';
import { PATH_GRID_INFERRED } from '@/app/path';
import MediaGridSidebar from './MediaGridSidebar';
import MediaGridContainer from './MediaGridContainer';
import { ComponentProps, Suspense, use, useMemo, useRef, useSyncExternalStore } from 'react';
import clsx from 'clsx/lite';
import MaskedScroll from '@/components/MaskedScroll';
import { IS_RECENTS_FIRST, SHOW_CATEGORIES_ON_MOBILE } from '@/app/config';
import { SortBy } from './sort';
import useViewportHeight from '@/utility/useViewportHeight';
import TopMediaEntities from './TopMediaEntities';
import AnimateItems from '@/components/AnimateItems';
import { hasEnoughTopEntities } from '@/category/mobile';
import type { MediaSetCategories } from '@/category';
import { useReportMediaFeedSort } from './sort/useMediaSortQuery';

type GridCategoryData = Promise<MediaSetCategories>;
type SidebarProps = Omit<ComponentProps<typeof MediaGridSidebar>, keyof MediaSetCategories>;
type AboutText = Pick<SidebarProps, 'aboutTextSafelyParsedHtml' | 'aboutTextHasBrParagraphBreaks'>;
type GridSidebarProps = Omit<SidebarProps, keyof AboutText | 'containerHeight'> & {
  categoryData: GridCategoryData
  aboutText?: Promise<AboutText>
};

// Match the md breakpoint used by AppGrid's desktop sidebar column.
const desktopSidebarQuery = () => window.matchMedia?.('(min-width: 48rem)');

const subscribeToDesktopSidebar = (onChange: () => void) => {
  const query = desktopSidebarQuery();
  if (query?.addEventListener) {
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }
  query?.addListener?.(onChange);
  return () => query?.removeListener?.(onChange);
};

const shouldMountDesktopSidebar = () => desktopSidebarQuery()?.matches ?? true;
// The server has no viewport. Preserve desktop HTML and let CSS hide it on
// phones until hydration can release the sidebar and its observers.
const shouldRenderDesktopSidebarOnServer = () => true;

function MobileGridCategories({ categoryData }: { categoryData: GridCategoryData }) {
  const categories = use(categoryData);
  if (!hasEnoughTopEntities(categories)) { return null; }
  return <AnimateItems
    className="md:hidden"
    type="bottom"
    items={[
      <div key="mobile-sidebar" className="flex gap-x-2 mb-4">
        <TopMediaEntities className="grow" {...categories} />
      </div>,
    ]}
  />;
}

function DesktopGridCategories({
  categoryData, aboutText, ...props
}: GridSidebarProps & { containerHeight: number }) {
  const categories = use(categoryData);
  const about = aboutText ? use(aboutText) : undefined;
  return <MediaGridSidebar {...categories} {...about} {...props} />;
}

function DesktopGridSidebar(props: GridSidebarProps) {
  const isDesktop = useSyncExternalStore(
    subscribeToDesktopSidebar, shouldMountDesktopSidebar, shouldRenderDesktopSidebarOnServer,
  );
  return isDesktop ? <DesktopGridSidebarContent {...props} /> : null;
}

function DesktopGridSidebarContent(props: GridSidebarProps) {
  const ref = useRef<HTMLDivElement>(null);
  const viewportHeight = useViewportHeight();
  const containerHeight = useMemo(() =>
    viewportHeight - (ref.current?.getBoundingClientRect().y ?? 0),
  [viewportHeight]);

  return <MaskedScroll
    ref={ref}
    className={clsx(
      'sticky top-0',
      // Optical adjustment for headerless recents
      IS_RECENTS_FIRST ? '-mb-4.5 -mt-4.5' : '-mb-5 -mt-5',
      'max-h-screen py-4',
    )}
    fadeSize={100}
    setMaxSize={false}
  >
    <Suspense>
      <DesktopGridCategories {...props} containerHeight={containerHeight} />
    </Suspense>
  </MaskedScroll>;
}

export default function MediaGridPageClient({
  photos,
  photosCount,
  photosCountWithExcludes,
  initialHasMore,
  initialShuffleAfterId,
  sortBy,
  sortWithPriority,
  shuffleSeed,
  categoryData,
  aboutText,
}: {
  categoryData: GridCategoryData
  aboutText?: Promise<AboutText>
  photos: Media[]
  photosCount: number
  photosCountWithExcludes: number | Promise<number>
  initialHasMore?: boolean
  initialShuffleAfterId?: string
  sortBy: SortBy
  sortWithPriority: boolean
  shuffleSeed?: string
}) {
  useReportMediaFeedSort(sortBy);
  return (
    <div data-media-feed-sort={sortBy}>
      {SHOW_CATEGORIES_ON_MOBILE &&
        <Suspense fallback={<div className="h-14 md:hidden" aria-hidden="true" />}>
          <MobileGridCategories categoryData={categoryData} />
        </Suspense>}
      <MediaGridContainer
        cacheKey={`page-${PATH_GRID_INFERRED}`}
        photos={photos}
        count={photosCount}
        initialHasMore={initialHasMore}
        initialShuffleAfterId={initialShuffleAfterId}
        sortBy={sortBy}
        sortWithPriority={sortWithPriority}
        shuffleSeed={shuffleSeed}
        excludeFromFeeds
        prioritizeInitialMedia
        sidebar={
          <DesktopGridSidebar
            categoryData={categoryData}
            photosCount={photosCountWithExcludes}
            aboutText={aboutText}
          />
        }
      />
    </div>
  );
}

'use client';

import { Media } from '.';
import { PATH_GRID_INFERRED } from '@/app/path';
import MediaGridSidebar from './MediaGridSidebar';
import MediaGridContainer from './MediaGridContainer';
import { ComponentProps, Suspense, use, useMemo, useRef } from 'react';
import clsx from 'clsx/lite';
import MaskedScroll from '@/components/MaskedScroll';
import { IS_RECENTS_FIRST, SHOW_CATEGORIES_ON_MOBILE } from '@/app/config';
import { SortBy } from './sort';
import useViewportHeight from '@/utility/useViewportHeight';
import TopMediaEntities from './TopMediaEntities';
import AnimateItems from '@/components/AnimateItems';
import { hasEnoughTopEntities } from '@/category/mobile';
import type { MediaSetCategories } from '@/category';

type GridCategoryData = Promise<MediaSetCategories>;
type SidebarProps = Omit<ComponentProps<typeof MediaGridSidebar>, keyof MediaSetCategories>;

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

function DesktopGridCategories({ categoryData, ...props }: SidebarProps & { categoryData: GridCategoryData }) {
  const categories = use(categoryData);
  return <MediaGridSidebar {...categories} {...props} />;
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
  aboutTextSafelyParsedHtml,
  aboutTextHasBrParagraphBreaks,
}: Pick<SidebarProps, 'aboutTextSafelyParsedHtml' | 'aboutTextHasBrParagraphBreaks'> & {
  categoryData: GridCategoryData
  photos: Media[]
  photosCount: number
  photosCountWithExcludes: number | Promise<number>
  initialHasMore?: boolean
  initialShuffleAfterId?: string
  sortBy: SortBy
  sortWithPriority: boolean
  shuffleSeed?: string
}) {
  const ref = useRef<HTMLDivElement>(null);

  const viewPortHeight = useViewportHeight();
  const containerHeight = useMemo(() =>
    viewPortHeight - (ref.current?.getBoundingClientRect().y ?? 0),
  [viewPortHeight]);

  return (
    <div>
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
          <MaskedScroll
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
              <DesktopGridCategories
                categoryData={categoryData}
                photosCount={photosCountWithExcludes}
                containerHeight={containerHeight}
                aboutTextSafelyParsedHtml={aboutTextSafelyParsedHtml}
                aboutTextHasBrParagraphBreaks={aboutTextHasBrParagraphBreaks}
              />
            </Suspense>
          </MaskedScroll>
        }
      />
    </div>
  );
}

import type { ComponentProps } from 'react';
import MediaGridPageClient from './MediaGridPageClient';
import { PAGE_ABOUT } from '@/app/config';
import { GRID_METADATA_FIRST_PAGE_SIZE } from '.';
import { getPublicFeedPageUrl } from './public-feed-page-url';
import { SHUFFLE_GRID_PRELOAD } from './sort/reload';

export default function MediaGridPage(
  props: ComponentProps<typeof MediaGridPageClient>,
) {
  const source = PAGE_ABOUT;
  // Stream optional sidebar text with the other sidebar data.
  const aboutText = source
    ? import('@/utility/html').then(({
      htmlHasBrParagraphBreaks, safelyParseFormattedHtml,
    }) => ({
      aboutTextSafelyParsedHtml: safelyParseFormattedHtml(source),
      aboutTextHasBrParagraphBreaks: htmlHasBrParagraphBreaks(source),
    }))
    : undefined;

  const { photos, photosCount, initialHasMore, initialShuffleAfterId, sortBy,
    sortWithPriority, shuffleSeed } = props;
  const shuffle = sortBy === 'shuffle';
  const preloadNextPage = photos.length > 0 &&
    (!shuffle || Boolean(shuffleSeed && initialShuffleAfterId)) &&
    (initialHasMore ?? photosCount > photos.length);
  const nextPage = preloadNextPage ? getPublicFeedPageUrl({
    offset: 0,
    excludeFromFeeds: true,
    limit: GRID_METADATA_FIRST_PAGE_SIZE,
    hidden: 'exclude',
    sortBy,
    sortWithPriority,
    ...(shuffle
      ? { shuffleSeed, shuffleAfterId: initialShuffleAfterId }
      : { excludeIds: photos.map(({ id }) => id) }),
  }) : undefined;

  return <>
    {nextPage && (shuffle ? <script
      data-grid-next-page={nextPage}
      dangerouslySetInnerHTML={{ __html: SHUFFLE_GRID_PRELOAD }}
    /> : <link rel="preload" as="fetch" crossOrigin="anonymous"
      fetchPriority="low" href={nextPage}
    />)}
    <MediaGridPageClient {...props} aboutText={aboutText} />
  </>;
}

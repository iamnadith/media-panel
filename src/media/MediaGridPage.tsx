import type { ComponentProps } from 'react';
import MediaGridPageClient from './MediaGridPageClient';
import { PAGE_ABOUT } from '@/app/config';
import { GRID_METADATA_FIRST_PAGE_SIZE } from '.';
import { getPublicFeedPageUrl } from './public-feed-page-url';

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

  const { photos, photosCount, initialHasMore, sortBy, sortWithPriority } = props;
  const preloadNextPage = photos.length > 0 && sortBy !== 'shuffle' &&
    (initialHasMore ?? photosCount > photos.length);

  return <>
    {preloadNextPage && <link
      rel="preload"
      as="fetch"
      crossOrigin="anonymous"
      fetchPriority="low"
      href={getPublicFeedPageUrl({
        offset: 0,
        excludeFromFeeds: true,
        excludeIds: photos.map(({ id }) => id),
        limit: GRID_METADATA_FIRST_PAGE_SIZE,
        hidden: 'exclude',
        sortBy,
        sortWithPriority,
      })}
    />}
    <MediaGridPageClient {...props} aboutText={aboutText} />
  </>;
}

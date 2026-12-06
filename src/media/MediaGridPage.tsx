import type { ComponentProps } from 'react';
import MediaGridPageClient from './MediaGridPageClient';
import { PAGE_ABOUT } from '@/app/config';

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

  return <MediaGridPageClient {...props} aboutText={aboutText} />;
}

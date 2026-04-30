import MediaTag from '@/tag/MediaTag';
import { isTagFavs } from '.';
import MediaFavs from './MediaFavs';
import { EntityLinkExternalProps } from '@/components/entity/EntityLink';
import { Fragment } from 'react';

export default function MediaTags({
  tags,
  tagCounts = {},
  contrast,
  prefetch,
}: {
  tags: string[]
  tagCounts?: Record<string, number>
} & EntityLinkExternalProps) {
  return (
    <div className="flex flex-col">
      {tags.map(tag =>
        <Fragment key={tag}>
          {isTagFavs(tag)
            ? <MediaFavs {...{
              contrast,
              prefetch,
              hoverCount: tagCounts[tag],
            }} />
            : <MediaTag {...{
              tag,
              contrast,
              prefetch, hoverCount: tagCounts[tag] }} />}
        </Fragment>)}
    </div>
  );
}

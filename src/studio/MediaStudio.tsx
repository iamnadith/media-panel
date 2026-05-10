'use client';

import { pathForStudio } from '@/app/path';
import EntityLink, { EntityLinkExternalProps } from '@/components/entity/EntityLink';
import IconAlbum from '@/components/icons/IconAlbum';

export default function MediaStudio({
  studio,
  ...props
}: {
  studio: string
} & EntityLinkExternalProps) {
  return (
    <EntityLink
      {...props}
      label={studio}
      path={pathForStudio(studio)}
      hoverQueryOptions={{ studio }}
      icon={<IconAlbum className="translate-y-[-0.5px]" />}
    />
  );
}

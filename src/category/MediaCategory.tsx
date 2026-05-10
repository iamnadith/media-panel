'use client';

import { pathForCategory } from '@/app/path';
import EntityLink, { EntityLinkExternalProps } from '@/components/entity/EntityLink';
import IconTag from '@/components/icons/IconTag';
import { formatMediaStringEntity } from '@/media/MediaStringEntity';

export default function MediaCategory({
  category,
  label,
  ...props
}: {
  category: string
  label?: string
} & EntityLinkExternalProps) {
  return (
    <EntityLink
      {...props}
      label={label ?? formatMediaStringEntity(category)}
      path={pathForCategory(category)}
      hoverQueryOptions={{ category }}
      icon={<IconTag size={14} className="translate-x-[0.5px]" />}
    />
  );
}

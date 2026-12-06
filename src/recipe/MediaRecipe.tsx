'use client';

import { pathForRecipe } from '@/app/path';
import EntityLink, {
  EntityLinkExternalProps,
} from '@/components/entity/EntityLink';
import { formatRecipe } from '.';
import clsx from 'clsx/lite';
import { ComponentProps } from 'react';
import IconRecipe from '@/components/icons/IconRecipe';
import MediaRecipeOverlayButton from './MediaRecipeOverlayButton';
import useCategoryCounts from '@/category/useCategoryCounts';

export default function MediaRecipe({
  ref,
  recipe,
  toggleRecipeOverlay,
  isShowingRecipeOverlay,
  ...props
}: {
  recipe: string
} & Partial<ComponentProps<typeof MediaRecipeOverlayButton>>
  & EntityLinkExternalProps) {
  const { getRecipeCount } = useCategoryCounts(props.hoverCount == null);
  return (
    <EntityLink
      {...props}
      ref={ref}
      title="Recipe"
      label={formatRecipe(recipe)}
      path={pathForRecipe(recipe)}
      hoverQueryOptions={{ recipe }}
      icon={<IconRecipe
        size={16}
        className={clsx(
          props.badged && 'translate-x-[-1px] translate-y-[-1px]',
        )}
      />}
      action={toggleRecipeOverlay &&
        <MediaRecipeOverlayButton {...{
          toggleRecipeOverlay,
          isShowingRecipeOverlay,
        }} />}
      hoverCount={props.hoverCount ?? getRecipeCount(recipe)}
    />
  );
}

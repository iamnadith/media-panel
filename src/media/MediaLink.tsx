'use client';

import { ReactNode, ComponentProps, RefObject, useRef } from 'react';
import { Media, titleForMedia } from '@/media';
import { MediaSetCategory } from '@/category';
import { AnimationConfig } from '../components/AnimateItems';
import { useAppMediaState } from '@/app/AppState';
import { pathForMedia } from '@/app/path';
import type { SortBy } from './sort';
import { clsx } from 'clsx/lite';
import LinkWithStatus from '@/components/LinkWithStatus';
import Spinner from '@/components/Spinner';
import LinkWithLoaderBackground from '@/components/LinkWithLoaderBackground';
import { rememberMediaScrollPosition } from './useMediaScrollRestoration';
import type { MediaDestination } from './detail-navigation';
import useMediaRoutePrefetch from './useMediaRoutePrefetch';

export default function MediaLink({
  ref,
  photo,
  destination,
  scroll,
  prefetch,
  prefetchOnIntent = Boolean(prefetch),
  rememberAnchor = true,
  nextMediaAnimation,
  className,
  children: _children,
  loaderType = 'spinner',
  onNavigateStart,
  sortBy,
  shuffleSeed,
  query,
  ...categories
}: {
  ref?: RefObject<HTMLAnchorElement | null>
  photo?: Media
  destination?: MediaDestination
  scroll?: boolean
  prefetch?: boolean | null
  prefetchOnIntent?: boolean
  rememberAnchor?: boolean
  nextMediaAnimation?: AnimationConfig
  className?: string
  children?: ReactNode
  loaderType?: 'spinner' | 'badge'
  onNavigateStart?: () => void
  sortBy?: SortBy
  shuffleSeed?: string
  query?: string
} & MediaSetCategory) {
  const { setNextMediaAnimation } = useAppMediaState();
  const localRef = useRef<HTMLAnchorElement>(null);
  const anchorRef = ref ?? localRef;

  const target = destination ?? (photo && {
    id: photo.id,
    href: pathForMedia({ photo, sortBy, shuffleSeed, query, ...categories }),
  });
  const intentPrefetch = useMediaRoutePrefetch(
    prefetchOnIntent ? target?.href : undefined,
  );
  const linkProps:
    Omit<ComponentProps<typeof LinkWithStatus>, 'children'> |
    undefined = target
      ? (() => {
        const { href, id } = target;
        return {
          ref: anchorRef,
          className,
          href,
          'data-media-id': id,
          onNavigate: () => {
            intentPrefetch.cancel();
            onNavigateStart?.();
            if (rememberAnchor) {
              rememberMediaScrollPosition(id, anchorRef.current ?? undefined);
            }
            if (nextMediaAnimation) {
              setNextMediaAnimation?.(nextMediaAnimation);
            }
          },
          onPointerEnter: (event: React.PointerEvent<HTMLAnchorElement>) => {
            if (event.pointerType !== 'touch') { intentPrefetch.onHover(event.currentTarget); }
          },
          onPointerLeave: intentPrefetch.cancel,
          onFocus: (event: React.FocusEvent<HTMLAnchorElement>) => {
            if (event.currentTarget.matches(':focus-visible')) {
              intentPrefetch.onFocusVisible();
            }
          },
          scroll,
          prefetch,
        };
      })()
      : undefined;

  const children = photo
    ? (_children ?? titleForMedia(photo))
    : _children;

  return (
    linkProps
      ? loaderType === 'spinner'
        ? <LinkWithStatus {...linkProps} flickerThreshold={0}>
          {({ isLoading }) => <>
            {children}
            {isLoading && <>
              &nbsp;<Spinner className="translate-y-[0.5px]" />
            </>}
          </>}
        </LinkWithStatus>
        : <LinkWithLoaderBackground
          {...linkProps}
          offsetPadding
        >
          {children}
        </LinkWithLoaderBackground>
      : <span className={clsx(
        'text-gray-300 dark:text-gray-700 cursor-default',
        className,
      )}>
        {children}
      </span>
  );
};

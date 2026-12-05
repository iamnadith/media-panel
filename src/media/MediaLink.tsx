'use client';

import { ReactNode, ComponentProps, RefObject, useRef } from 'react';
import { Media, titleForMedia } from '@/media';
import { MediaSetCategory } from '@/category';
import { AnimationConfig } from '../components/AnimateItems';
import { useAppState } from '@/app/AppState';
import { useRouter } from 'next/navigation';
import { pathForMedia } from '@/app/path';
import type { SortBy } from './sort';
import { clsx } from 'clsx/lite';
import LinkWithStatus from '@/components/LinkWithStatus';
import Spinner from '@/components/Spinner';
import LinkWithLoaderBackground from '@/components/LinkWithLoaderBackground';
import { rememberMediaScrollPosition } from './useMediaScrollRestoration';
import type { MediaDestination } from './detail-navigation';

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
  const { setNextMediaAnimation } = useAppState();
  const router = useRouter();
  const localRef = useRef<HTMLAnchorElement>(null);
  const anchorRef = ref ?? localRef;

  const target = destination ?? (photo && {
    id: photo.id,
    href: pathForMedia({ photo, sortBy, shuffleSeed, query, ...categories }),
  });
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
            onNavigateStart?.();
            if (rememberAnchor) {
              rememberMediaScrollPosition(id, anchorRef.current ?? undefined);
            }
            if (nextMediaAnimation) {
              setNextMediaAnimation?.(nextMediaAnimation);
            }
          },
          onPointerEnter: (event: React.PointerEvent<HTMLAnchorElement>) => {
            // Next's viewport prefetch is not reliable for controls that are
            // below the fold. Keep hover warming without treating the
            // implicit pointer enter at the start of a touch scroll as intent.
            if (prefetchOnIntent && event.pointerType !== 'touch') {
              router.prefetch(href);
            }
          },
          onFocus: () => {
            if (prefetchOnIntent) {
              router.prefetch(href);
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

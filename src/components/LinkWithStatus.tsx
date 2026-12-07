'use client';

import { ComponentProps, forwardRef, ReactNode, useState } from 'react';
import Link from 'next/link';
import LinkWithStatusChild from './primitives/LinkWithStatusChild';
import clsx from 'clsx/lite';

type LinkWithStatusProps = Omit<ComponentProps<typeof Link>, 'children' | 'onLoad'> & {
  children: ReactNode | ((props: { isLoading: boolean }) => ReactNode)
  loadingClassName?: string
  // For hoisting state to a parent component, e.g., <EntityLink />
  isLoading?: boolean
  setIsLoading?: (isLoading: boolean) => void
  onLoad?: () => void
  flickerThreshold?: number
  trackLoadingStatus?: boolean
};

const LinkWithStatus = forwardRef<HTMLAnchorElement, LinkWithStatusProps>(function LinkWithStatus({
  children,
  className,
  loadingClassName,
  isLoading: isLoadingProp = false,
  setIsLoading: setIsLoadingProp,
  onLoad,
  flickerThreshold,
  trackLoadingStatus = true,
  ...props
}, ref) {
  const [_isLoading, _setIsLoading] = useState(false);
  const isLoading = isLoadingProp || _isLoading;
  const setIsLoading = setIsLoadingProp || _setIsLoading;

  const isControlled = typeof children === 'function';
  const content = isControlled ? children({ isLoading }) : children;

  return <Link
    ref={ref}
    {...props}
    className={clsx(
      'transition-[colors,opacity]',
      (loadingClassName || isControlled)
        ? 'opacity-100'
        : isLoading ? 'opacity-50' : 'opacity-100',
      className,
      isLoading && loadingClassName,
    )}
  >
    <>
      {content}
      {(trackLoadingStatus || isLoading) &&
        <LinkWithStatusChild {...{ setIsLoading, flickerThreshold, onLoad }} />}
    </>
  </Link>;
});

LinkWithStatus.displayName = 'LinkWithStatus';

export default LinkWithStatus;

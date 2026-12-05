import { clsx } from 'clsx/lite';
import { SHOULD_PREFETCH_ALL_LINKS } from '@/app/config';
import { ComponentProps, ReactNode, RefObject } from 'react';
import Spinner from '../Spinner';
import LinkWithIconLoader from '../LinkWithIconLoader';
import Tooltip from '../Tooltip';

const WIDTH_CLASS         = 'w-[42px]';
const WIDTH_CLASS_NARROW  = 'w-[36px]';

export default function SwitcherItem({
  icon,
  title,
  ariaLabel,
  href,
  hrefRef,
  className: classNameProp,
  onClick,
  onNavigate,
  active,
  isInteractive = true,
  noPadding,
  prefetch = SHOULD_PREFETCH_ALL_LINKS,
  onPrefetch,
  tooltip,
  width = 'normal',
  showLoader = true,
  loadingDelay,
}: {
  icon: ReactNode
  title?: string
  ariaLabel?: string
  href?: string
  hrefRef?: RefObject<HTMLAnchorElement | null>
  className?: string
  onClick?: () => void
  onNavigate?: () => void
  active?: boolean
  isInteractive?: boolean
  noPadding?: boolean
  prefetch?: boolean
  onPrefetch?: (href: string) => void
  tooltip?: ComponentProps<typeof Tooltip>
  width?: 'narrow' | 'normal'
  showLoader?: boolean
  loadingDelay?: number
}) {
  const widthClass = width === 'narrow' ? WIDTH_CLASS_NARROW : WIDTH_CLASS;
  const className = clsx(
    'flex items-center justify-center border-0 bg-transparent p-0 shadow-none',
    'rounded-none focus:outline-none focus-visible:outline-none focus-visible:ring-0',
    `${widthClass} h-[28px]`,
    isInteractive && 'cursor-pointer',
    isInteractive && 'hover:bg-gray-100/60 active:bg-gray-100',
    isInteractive && 'dark:hover:bg-gray-900/75 dark:active:bg-gray-900',
    active
      ? 'text-black dark:text-white'
      : 'text-gray-400 dark:text-gray-600',
    active
      ? 'hover:text-black dark:hover:text-white'
      : 'hover:text-gray-700 dark:hover:text-gray-400',
    classNameProp,
  );

  const renderIcon = () => noPadding
    ? icon
    : <span className={clsx(
      'w-[28px] h-[24px]',
      'flex items-center justify-center',
    )}>
      {icon}
    </span>;

  const label = ariaLabel ?? (
    typeof tooltip?.content === 'string' ? tooltip.content : undefined
  );

  const content = href
    ? <LinkWithIconLoader {...{
      href,
      ref: hrefRef,
      title,
      'aria-label': label,
      onClick,
      onNavigate,
      className,
      prefetch,
      onPointerEnter: onPrefetch && (event => {
        if (event.pointerType === 'mouse') { onPrefetch(href); }
      }),
      onFocus: onPrefetch && (event => {
        if (event.currentTarget.matches(':focus-visible')) { onPrefetch(href); }
      }),
      trackLoadingStatus: showLoader,
      flickerThreshold: loadingDelay,
      icon: renderIcon(),
      loader: showLoader ? <Spinner /> : undefined,
    }} />
    : onClick
      ? <button
        type="button"
        aria-label={label}
        {...{ title, className }}
        onClick={event => {
          // Keep keyboard focus on the action when the tooltip wraps it.
          if (event.detail === 0) { event.stopPropagation(); }
          onClick();
        }}
      >
        {renderIcon()}
      </button>
      : <div {...{ title, className }}>{renderIcon()}</div>;

  return (
    tooltip
      ? <Tooltip
        {...tooltip}
        classNameTrigger={widthClass}
        delayDuration={500}
      >
        {content}
      </Tooltip>
      : content
  );
};

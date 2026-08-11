'use client';

import { clsx } from 'clsx/lite';
import IconFavs from '@/components/icons/IconFavs';
import usePersonalFavorite from '@/auth/usePersonalFavorite';

export default function PersonalFavoriteButton({
  mediaId,
  readOnly,
  hidden,
  className,
}: {
  mediaId: string
  readOnly?: boolean
  hidden?: boolean
  className?: string
}) {
  const {
    isFavorite,
    isLoading,
    isReady,
    isUserSignedIn,
    toggle,
  } = usePersonalFavorite(mediaId);

  if (
    !isUserSignedIn ||
    (readOnly && (!isReady || !isFavorite))
  ) { return null; }

  const classes = clsx(
    'absolute right-2 top-2 z-30',
    'inline-flex size-8 items-center justify-center rounded-full',
    'bg-black/45 text-white shadow-sm backdrop-blur-sm',
    'transition-[opacity,transform,background-color] duration-150',
    hidden && 'pointer-events-none scale-90 opacity-0',
    className,
  );

  if (readOnly) {
    return (
      <span className={classes} aria-label="Saved to favorites">
        <IconFavs size={14} highlight />
      </span>
    );
  }

  return (
    <button
      type="button"
      className={clsx(
        classes,
        'hover:bg-black/65 focus-visible:outline-2',
        'focus-visible:outline-white disabled:opacity-50',
      )}
      aria-label={isFavorite
        ? 'Remove from favorites'
        : 'Add to favorites'}
      aria-pressed={isFavorite}
      disabled={isLoading}
      onClick={event => {
        event.preventDefault();
        event.stopPropagation();
        void toggle();
      }}
    >
      <IconFavs size={15} highlight={isFavorite} />
    </button>
  );
}

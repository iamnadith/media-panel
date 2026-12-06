'use client';

import { clsx } from 'clsx/lite';
import { useCallback, useState } from 'react';

const avatarInitials = (name?: string, email?: string) =>
  (name || email || 'User')
    .split(/\s+|@/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase())
    .join('') || 'U';

export default function UserAvatar({
  name,
  email,
  profileImageUrl,
  sizeClass = 'size-10',
  textClassName,
  showInitialsFallback = false,
  borderless = false,
  revealOnLoad = false,
  onImageStateChange,
  className,
}: {
  name?: string
  email?: string
  profileImageUrl?: string
  sizeClass?: string
  textClassName?: string
  showInitialsFallback?: boolean
  borderless?: boolean
  revealOnLoad?: boolean
  onImageStateChange?: (state: { url: string, loaded: boolean }) => void
  className?: string
}) {
  const [loadedUrl, setLoadedUrl] = useState<string>();
  const updateImageState = useCallback((loaded: boolean) => {
    if (!profileImageUrl) { return; }
    setLoadedUrl(loaded ? profileImageUrl : undefined);
    onImageStateChange?.({ url: profileImageUrl, loaded });
  }, [onImageStateChange, profileImageUrl]);
  const avatarRef = useCallback((image: HTMLImageElement | null) => {
    if (revealOnLoad && image?.complete && image.naturalWidth > 0) {
      updateImageState(true);
    }
  }, [revealOnLoad, updateImageState]);
  const imageReady = loadedUrl === profileImageUrl;
  return (
    <span
      className={clsx(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full',
        !borderless && 'border border-medium',
        !revealOnLoad && 'bg-dim text-main',
        sizeClass,
        className,
      )}
      aria-hidden="true"
    >
      {profileImageUrl
        ? <img
          key={profileImageUrl}
          ref={revealOnLoad ? avatarRef : undefined}
          src={profileImageUrl}
          alt=""
          onLoad={revealOnLoad ? () => updateImageState(true) : undefined}
          onError={revealOnLoad ? () => updateImageState(false) : undefined}
          className={clsx('size-full rounded-full object-cover', revealOnLoad &&
            (imageReady ? 'site-header-avatar-icon' : 'opacity-0'))}
        />
        : showInitialsFallback
          ? <span className={clsx('font-bold leading-none', textClassName)}>
            {avatarInitials(name, email)}
          </span>
          : <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="absolute top-[22%] size-[30%] rounded-full border-[1.5px] border-current opacity-70" />
            <span className="absolute bottom-[18%] h-[34%] w-[54%] rounded-t-full border-[1.5px] border-b-0 border-current opacity-70" />
          </span>}
    </span>
  );
}

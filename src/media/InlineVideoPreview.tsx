'use client';

import { clsx } from 'clsx/lite';
import { useState } from 'react';

export default function InlineVideoPreview({
  src,
  onError,
}: {
  src: string
  onError: () => void
}) {
  const [isReady, setIsReady] = useState(false);
  return <video
    className={clsx(
      'absolute inset-0 w-full h-full object-cover',
      'transition-opacity duration-150',
      isReady ? 'opacity-100' : 'opacity-0',
    )}
    playsInline
    muted
    loop
    autoPlay
    disablePictureInPicture
    disableRemotePlayback
    preload="auto"
    src={src}
    onLoadStart={() => setIsReady(false)}
    onLoadedData={() => setIsReady(true)}
    onCanPlay={event => {
      void event.currentTarget.play().catch(() => setIsReady(false));
    }}
    onPlaying={() => setIsReady(true)}
    onWaiting={() => setIsReady(false)}
    onStalled={() => setIsReady(false)}
    onError={onError}
  />;
}

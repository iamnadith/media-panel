'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import { useAppState } from '@/app/AppState';
import DeferredCommandK from '@/cmdk/DeferredCommandK';
import useOnPathChange from '@/utility/useOnPathChange';

const GlobalMediaUpload = dynamic(() => import('@/media/GlobalMediaUpload'));
const ShareModals = dynamic(() => import('@/share/ShareModals'));
const RecipeModal = dynamic(() => import('@/recipe/RecipeModal'));

export default function DeferredGlobalFeatures({
  onLastUpload,
}: {
  onLastUpload: () => Promise<void>
}) {
  const { shareModalProps, setShareModalProps, recipeModalProps } = useAppState();
  const [isReady, setIsReady] = useState(false);
  // Clear a share request even when navigation happens before its code loads.
  useOnPathChange(useCallback(() => setShareModalProps?.(undefined), [setShareModalProps]));

  useEffect(() => {
    const windowWithIdle = window as typeof window & {
      requestIdleCallback?: (
        callback: () => void,
        options?: { timeout: number },
      ) => number
      cancelIdleCallback?: (id: number) => void
    };
    const id = windowWithIdle.requestIdleCallback
      ? windowWithIdle.requestIdleCallback(
        () => setIsReady(true),
        { timeout: 1000 },
      )
      : window.setTimeout(() => setIsReady(true), 250);
    return () => {
      if (windowWithIdle.cancelIdleCallback) {
        windowWithIdle.cancelIdleCallback(id);
      } else {
        window.clearTimeout(id);
      }
    };
  }, []);

  return <>
    <DeferredCommandK />
    {isReady && <GlobalMediaUpload shouldResize={false} onLastUpload={onLastUpload} />}
    {shareModalProps && <ShareModals />}
    {recipeModalProps && <RecipeModal />}
  </>;
}

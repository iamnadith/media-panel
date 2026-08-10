'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';

const GlobalMediaUpload = dynamic(() => import('@/media/GlobalMediaUpload'));
const ShareModals = dynamic(() => import('@/share/ShareModals'));
const RecipeModal = dynamic(() => import('@/recipe/RecipeModal'));
const AdminBatchEditPanel = dynamic(
  () => import('@/admin/select/AdminBatchEditPanel'),
);
const CommandK = dynamic(() => import('@/cmdk/CommandK'));

export default function DeferredGlobalFeatures({
  onLastUpload,
  onBatchActionComplete,
}: {
  onLastUpload: () => Promise<void>
  onBatchActionComplete: () => Promise<void>
}) {
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    const windowWithIdle = window as typeof window & {
      requestIdleCallback?: (callback: () => void) => number
      cancelIdleCallback?: (id: number) => void
    };
    const id = windowWithIdle.requestIdleCallback
      ? windowWithIdle.requestIdleCallback(() => setIsReady(true))
      : window.setTimeout(() => setIsReady(true), 250);
    return () => {
      if (windowWithIdle.cancelIdleCallback) {
        windowWithIdle.cancelIdleCallback(id);
      } else {
        window.clearTimeout(id);
      }
    };
  }, []);

  if (!isReady) { return null; }

  return <>
    <GlobalMediaUpload shouldResize={false} onLastUpload={onLastUpload} />
    <ShareModals />
    <RecipeModal />
    <AdminBatchEditPanel onBatchActionComplete={onBatchActionComplete} />
    <CommandK />
  </>;
}

'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  getMediaDisplayPreferencesAction,
  setVideoPreviewPreferenceAction,
  setWideGridPreferenceAction,
} from '@/auth/actions';
import type { MediaDisplayPreferences, VideoPreviewMode } from '@/auth/users';

const WIDE_GRID_STORAGE_KEY = 'app:wide-grid';
const VIDEO_PREVIEW_MODE_STORAGE_KEY = 'app:video-preview-mode';
const subscribeToHydration = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

const getStoredPreference = (key: string) => {
  if (typeof window === 'undefined') { return null; }
  try { return window.localStorage.getItem(key); } catch { return null; }
};

export default function useMediaDisplayPreferences(
  userId?: string,
  sessionPreferences?: MediaDisplayPreferences,
) {
  const [isWideGrid, setIsWideGrid] = useState(() =>
    getStoredPreference(WIDE_GRID_STORAGE_KEY) === '1');
  const [videoPreviewMode, setVideoPreviewMode] = useState<VideoPreviewMode>(() => {
    const value = getStoredPreference(VIDEO_PREVIEW_MODE_STORAGE_KEY);
    return value === 'off' || value === 'all' ? value : 'smart';
  });
  const hasHydrated = useSyncExternalStore(
    subscribeToHydration, getClientSnapshot, getServerSnapshot,
  );
  const localGrid = useRef(isWideGrid);
  const localPreview = useRef(videoPreviewMode);
  const saved = useRef<{
    userId: string
    wideGridEnabled: boolean
    videoPreviewMode: VideoPreviewMode
  } | undefined>(undefined);

  useEffect(() => {
    localGrid.current = isWideGrid;
    try {
      if (isWideGrid) { window.localStorage.setItem(WIDE_GRID_STORAGE_KEY, '1'); }
      else { window.localStorage.removeItem(WIDE_GRID_STORAGE_KEY); }
    } catch {}

    const current = saved.current;
    if (current && current.userId === userId && current.wideGridEnabled !== isWideGrid) {
      current.wideGridEnabled = isWideGrid;
      void setWideGridPreferenceAction(isWideGrid).catch(() => undefined);
    }
  }, [isWideGrid, userId]);

  useEffect(() => {
    localPreview.current = videoPreviewMode;
    try {
      window.localStorage.setItem(VIDEO_PREVIEW_MODE_STORAGE_KEY, videoPreviewMode);
    } catch {}

    const current = saved.current;
    if (current && current.userId === userId &&
      current.videoPreviewMode !== videoPreviewMode) {
      current.videoPreviewMode = videoPreviewMode;
      void setVideoPreviewPreferenceAction(videoPreviewMode).catch(() => undefined);
    }
  }, [videoPreviewMode, userId]);

  useEffect(() => {
    if (saved.current?.userId !== userId) { saved.current = undefined; }
    if (!userId || saved.current) { return; }
    let active = true;
    const initialGrid = localGrid.current;
    const initialPreview = localPreview.current;
    const preferencesRequest = sessionPreferences
      ? Promise.resolve(sessionPreferences)
      : getMediaDisplayPreferencesAction();
    void preferencesRequest.then(preferences => {
      if (!active || !preferences) { return; }

      // Let changes made while the request was pending win over stored values.
      const grid = localGrid.current !== initialGrid
        ? localGrid.current
        : preferences.wideGridEnabled ?? initialGrid;
      const preview = localPreview.current !== initialPreview
        ? localPreview.current
        : preferences.videoPreviewMode;

      // Mark hydrated values before updating state so only edits send writes.
      saved.current = { userId, wideGridEnabled: grid, videoPreviewMode: preview };
      setIsWideGrid(grid);
      setVideoPreviewMode(preview);
      if (grid !== preferences.wideGridEnabled) {
        void setWideGridPreferenceAction(grid).catch(() => undefined);
      }
      if (preview !== preferences.videoPreviewMode) {
        void setVideoPreviewPreferenceAction(preview).catch(() => undefined);
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [sessionPreferences, userId]);

  // Storage is unavailable to the server. Match its first markup before
  // exposing stored choices to icons, card layouts, and preview components.
  return {
    isWideGrid: hasHydrated && isWideGrid,
    setIsWideGrid,
    videoPreviewMode: hasHydrated ? videoPreviewMode : 'smart' as const,
    setVideoPreviewMode,
  };
}

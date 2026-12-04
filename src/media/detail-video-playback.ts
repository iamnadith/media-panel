import { useSyncExternalStore } from 'react';

const activePlayers = new Map<string, number>();
const listeners = new Set<() => void>();

const notify = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

const getServerSnapshot = () => false;

export const useDetailMainVideoPlayback = (mediaId?: string) =>
  useSyncExternalStore(
    subscribe,
    () => mediaId !== undefined && activePlayers.has(mediaId),
    getServerSnapshot,
  );

export const registerDetailMainVideoPlayback = (mediaId: string) => {
  const current = activePlayers.get(mediaId) ?? 0;
  activePlayers.set(mediaId, current + 1);
  if (current === 0) { notify(); }
  return () => {
    const remaining = (activePlayers.get(mediaId) ?? 1) - 1;
    if (remaining > 0) {
      activePlayers.set(mediaId, remaining);
    } else {
      activePlayers.delete(mediaId);
      notify();
    }
  };
};

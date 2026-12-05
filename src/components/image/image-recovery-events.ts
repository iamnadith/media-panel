type RecoveryEvent = 'visibilitychange' | 'online' | 'offline';

const subscribers = new Set<(event: RecoveryEvent) => void>();
const onVisibilityChange = () => subscribers.forEach(notify => notify('visibilitychange'));
const onOnline = () => subscribers.forEach(notify => notify('online'));
const onOffline = () => subscribers.forEach(notify => notify('offline'));

// A grid may have several unresolved images at once. Keep one set of browser
// listeners and detach it when the last image settles or leaves the viewport.
export const subscribeToImageRecovery = (notify: (event: RecoveryEvent) => void) => {
  if (!subscribers.size) {
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
  }
  subscribers.add(notify);
  return () => {
    if (!subscribers.delete(notify) || subscribers.size) { return; }
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
  };
};

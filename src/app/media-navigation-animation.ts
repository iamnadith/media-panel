import type { AnimationConfig } from '@/components/AnimateItems';

export function createMediaNavigationAnimation() {
  let pending: AnimationConfig | undefined;
  const listeners = new Set<() => void>();

  const set = (animation?: AnimationConfig) => {
    if (!animation && !pending) { return; }
    // Each navigation claims its own snapshot, even in the same direction.
    pending = animation ? { ...animation } : undefined;
    listeners.forEach(listener => listener());
  };

  return {
    set,
    getSnapshot: () => pending,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    clear(animation: AnimationConfig) {
      if (pending === animation) { set(); }
    },
  };
}

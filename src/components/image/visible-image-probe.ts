const MAX_ACTIVE_PROBES = 3;
const PROBE_TIMEOUT_MS = 5_000;
const pendingProbes = new Set<() => void>();
let activeProbes = 0;
let refillScheduled = false;

const startPendingProbes = () => {
  for (const start of pendingProbes) {
    if (activeProbes >= MAX_ACTIVE_PROBES) { return; }
    pendingProbes.delete(start);
    start();
  }
};

const scheduleProbeRefill = () => {
  if (refillScheduled || pendingProbes.size === 0) { return; }
  refillScheduled = true;
  queueMicrotask(() => {
    refillScheduled = false;
    startPendingProbes();
  });
};

export const queueVisibleImageProbe = (
  src: string,
  canStart: () => boolean,
  onLoad: () => void,
) => {
  let image: HTMLImageElement | undefined;
  let timeout: number | undefined;
  const clear = (cancelled = false) => {
    if (!image) { return; }
    window.clearTimeout(timeout);
    image.onload = null;
    image.onerror = null;
    if (!image.complete) { image.removeAttribute('src'); }
    image = undefined;
    activeProbes--;
    // A single React commit can cancel a whole group. Let its remaining
    // cleanups remove queued probes before refilling slots.
    if (cancelled) { scheduleProbeRefill(); }
    else { startPendingProbes(); }
  };
  const start = () => {
    if (!canStart()) { return; }
    activeProbes++;
    image = new window.Image();
    image.fetchPriority = 'high';
    image.onload = () => {
      clear();
      onLoad();
    };
    image.onerror = () => clear();
    timeout = window.setTimeout(clear, PROBE_TIMEOUT_MS);
    image.src = src;
  };
  pendingProbes.add(start);
  startPendingProbes();

  return () => {
    pendingProbes.delete(start);
    clear(true);
  };
};

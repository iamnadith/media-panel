const MAX_ACTIVE_PROBES = 3;
const PROBE_TIMEOUT_MS = 5_000;
type Subscriber = {
  canStart: () => boolean
  onLoad: (src: string) => void
  onFailure?: () => void
};
type Probe = {
  key: string
  src: string
  retry: boolean
  subscribers: Set<Subscriber>
  image?: HTMLImageElement
  timeout?: number
};

const probesByKey = new Map<string, Probe>();
const pendingProbes = new Set<Probe>();
let activeProbes = 0;
let refillScheduled = false;

const startPendingProbes = (retry = false) => {
  for (const probe of pendingProbes) {
    if (activeProbes >= MAX_ACTIVE_PROBES) { return; }
    if (probe.retry !== retry) { continue; }
    pendingProbes.delete(probe);
    if (![...probe.subscribers].some(subscriber => subscriber.canStart())) {
      probesByKey.delete(probe.key);
      continue;
    }
    const image = new window.Image();
    probe.image = image;
    activeProbes++;
    image.fetchPriority = 'high';
    image.onload = () => {
      finishProbe(probe);
      probe.subscribers.forEach(subscriber => {
        if (subscriber.canStart()) { subscriber.onLoad(probe.src); }
      });
    };
    const onFailure = () => {
      finishProbe(probe);
      probe.subscribers.forEach(subscriber => {
        if (subscriber.onFailure && subscriber.canStart()) { subscriber.onFailure(); }
      });
    };
    image.onerror = onFailure;
    probe.timeout = window.setTimeout(onFailure, PROBE_TIMEOUT_MS);
    image.src = probe.src;
  }
  if (!retry && pendingProbes.size > 0) { startPendingProbes(true); }
};

const scheduleProbeRefill = () => {
  if (refillScheduled || pendingProbes.size === 0) { return; }
  refillScheduled = true;
  queueMicrotask(() => {
    refillScheduled = false;
    startPendingProbes();
  });
};

const finishProbe = (probe: Probe, cancelled = false) => {
  if (probesByKey.get(probe.key) !== probe) { return; }
  probesByKey.delete(probe.key);
  pendingProbes.delete(probe);
  const { image } = probe;
  if (!image) { return; }
  window.clearTimeout(probe.timeout);
  image.onload = null;
  image.onerror = null;
  if (!image.complete) { image.removeAttribute('src'); }
  probe.image = undefined;
  activeProbes--;
  // Let all cleanups from a React commit run before refilling freed slots.
  if (cancelled) { scheduleProbeRefill(); }
  else { startPendingProbes(); }
};

export const queueVisibleImageProbe = (
  src: string,
  canStart: () => boolean,
  onLoad: (src: string) => void,
  { key = src, retry = false, onFailure }: {
    key?: string
    retry?: boolean
    onFailure?: () => void
  } = {},
) => {
  let probe = probesByKey.get(key);
  if (!probe) {
    probe = { key, src, retry, subscribers: new Set() };
    probesByKey.set(key, probe);
    pendingProbes.add(probe);
  } else if (!retry) {
    probe.retry = false;
  }
  const subscriber = { canStart, onLoad, onFailure };
  probe.subscribers.add(subscriber);
  startPendingProbes();

  return () => {
    probe.subscribers.delete(subscriber);
    if (probe.subscribers.size === 0) { finishProbe(probe, true); }
  };
};

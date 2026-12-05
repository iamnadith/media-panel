import { createHash, randomBytes } from 'node:crypto';
import { after } from 'next/server';
import { isShuffleSeed } from '.';

const HISTORY_SIZE = 2;
const CANDIDATE_COUNT = 5;
const NEIGHBOR_DISTANCE = 2;
const OPENING_CARD_COUNT = 8;
const CATALOG_TTL_MS = 5 * 60 * 1000;
const MAX_PREPARED_SEEDS = 32;
const MAX_PENDING_PREPARATIONS = 4;
type ShuffleCatalog = {
  ids?: string[], expiresAt?: number, pending?: Promise<string[]>,
  prepared: Map<string, string>, preparing: Set<string>
};
const catalog: ShuffleCatalog = (globalThis as typeof globalThis & {
  mediaPanelShuffleCatalog?: ShuffleCatalog;
}).mediaPanelShuffleCatalog ??= { prepared: new Map(), preparing: new Set() };

export const SHUFFLE_SEED_HISTORY_COOKIE = 'media-shuffle-seed-history';
export const SHUFFLE_SEED_HISTORY_MAX_AGE = 7 * 24 * 60 * 60;
export const createShuffleSeed = () => randomBytes(16).toString('hex');

export function getRecentShuffleSeeds(current: string | undefined, history: string | undefined) {
  return [...new Set([current, ...(history?.split('.') ?? [])].filter(isShuffleSeed))].slice(0, HISTORY_SIZE);
}

export function orderShuffleIds(ids: readonly string[], seed: string) {
  return ids.map(id => ({ id, hash: createHash('md5').update(seed + id).digest('hex') }))
    .sort((a, b) => {
      if (a.hash !== b.hash) { return a.hash < b.hash ? -1 : 1; }
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    })
    .map(({ id }) => id);
}

export function chooseShuffleCandidate(ids: readonly string[], previousSeeds: string[], candidates: string[]) {
  const previousPositions = previousSeeds.map(seed =>
    new Map(orderShuffleIds(ids, seed).map((id, index) => [id, index])));
  let best = candidates[0];
  let bestScore = Infinity;

  for (const seed of candidates) {
    const order = orderShuffleIds(ids, seed);
    let score = 0;
    for (const previous of previousPositions) {
      for (let index = 0; index < order.length; index++) {
        const oldPosition = previous.get(order[index])!;
        if (index < OPENING_CARD_COUNT && oldPosition < OPENING_CARD_COUNT) { score += 6; }
        for (let distance = 1; distance <= NEIGHBOR_DISTANCE && index + distance < order.length; distance++) {
          const oldDistance = Math.abs(oldPosition - previous.get(order[index + distance])!);
          if (oldDistance <= NEIGHBOR_DISTANCE) { score += oldDistance === 1 && distance === 1 ? 4 : 1; }
        }
      }
    }
    if (score < bestScore) { best = seed; bestScore = score; }
    if (score === 0) { break; }
  }
  return best;
}

function getCatalogIds(load: () => Promise<string[]>) {
  if (catalog.ids && (catalog.expiresAt ?? 0) > Date.now()) { return Promise.resolve(catalog.ids); }
  return catalog.pending ??= load()
    .then(ids => {
      catalog.ids = ids;
      catalog.expiresAt = Date.now() + CATALOG_TTL_MS;
      return ids;
    }).finally(() => { catalog.pending = undefined; });
}

const preparationKey = (previousSeeds: string[], owner?: string) => `${owner ?? ''}:${previousSeeds.join('.')}`;

export function takeMixedShuffleSeed(previousSeeds: string[], owner?: string) {
  const key = preparationKey(previousSeeds, owner);
  const prepared = catalog.prepared.get(key);
  catalog.prepared.delete(key);
  return prepared ?? createShuffleSeed();
}

export function scheduleMixedShuffleSeed(previousSeeds: string[], owner: string | undefined, load: () => Promise<string[]>) {
  if (!previousSeeds.length || catalog.preparing.size >= MAX_PENDING_PREPARATIONS) { return; }
  const key = preparationKey(previousSeeds, owner);
  if (catalog.prepared.has(key) || catalog.preparing.has(key)) { return; }
  catalog.preparing.add(key);
  after(async () => {
    try {
      const ids = await getCatalogIds(load);
      if (ids.length < 3) { return; }
      const candidates = Array.from({ length: CANDIDATE_COUNT }, createShuffleSeed);
      catalog.prepared.set(key, chooseShuffleCandidate(ids, previousSeeds, candidates));
      if (catalog.prepared.size > MAX_PREPARED_SEEDS) {
        const oldest = catalog.prepared.keys().next();
        if (!oldest.done) { catalog.prepared.delete(oldest.value); }
      }
    } catch {
      // A cold or unavailable catalog never delays the next shuffle.
    } finally {
      catalog.preparing.delete(key);
    }
  });
}

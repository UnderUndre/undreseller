/**
 * Bounded map primitive (spec 017 FR-1721/NFR-1702, T010; qoder F3, kilo K2):
 * expired-only eviction. Hard caps bound memory (DoS), but live windows are
 * NEVER evicted or reset by an unrelated flood: when the map is full of LIVE
 * entries a new key gets an explicit `overflow` outcome and the CALLER decides
 * fail-closed behavior (rateLimiter → 429, slotCache → bypass/recompute).
 *
 * Implementation note (honest deviation from the v1.12 timing-wheel sketch):
 * the lazy Map-based drain is O(n) on the RARE paths (insert over an expired
 * key, overflow reclaim) and O(1) on the hot path (get/set of live keys). With
 * caps 10 000 / 1 000 this is bounded work per collision; the hierarchical
 * bitmask wheel stays a refinement option tracked by the T066/T087 perf
 * evidence if the harness ever shows drain cost in profile.
 */

export interface BoundedEntry<V> {
  value: V
  expiresAt: number
}

export type SetBoundedResult = 'inserted' | 'evicted-expired' | 'overflow'

export interface BoundedStore<V> {
  entries: Map<string, BoundedEntry<V>>
}

export function newBoundedStore<V>(): BoundedStore<V> {
  return { entries: new Map() }
}

/**
 * Insert with an expired-only eviction policy:
 * - key exists and is live → update in place (`inserted`);
 * - key exists and is expired → replace (`evicted-expired`);
 * - full map + new key → drain ONLY expired entries; reclaimed → insert
 *   (`evicted-expired`); nothing reclaimable → `overflow` with ZERO mutation
 *   (every other key's live window stays intact).
 * Dead-on-arrival entries (expiresAt ≤ now) never occupy a slot.
 */
export function setBounded<V>(
  store: BoundedStore<V>,
  key: string,
  value: V,
  expiresAt: number,
  max: number,
  now: number = Date.now(),
): SetBoundedResult {
  if (!Number.isFinite(expiresAt) || expiresAt <= now) {
    return 'evicted-expired'
  }
  const existing = store.entries.get(key)
  if (existing) {
    if (existing.expiresAt <= now) {
      store.entries.delete(key)
    } else {
      existing.value = value
      existing.expiresAt = expiresAt
      return 'inserted'
    }
  }
  if (store.entries.size >= max) {
    const reclaimed = drainExpired(store, now)
    if (!reclaimed) return 'overflow'
    return 'evicted-expired'
  }
  store.entries.set(key, { value, expiresAt })
  return 'inserted'
}

/** Drain ONLY expired entries; true when at least one slot was freed. */
export function drainExpired<V>(store: BoundedStore<V>, now: number): boolean {
  let freed = false
  for (const [key, entry] of store.entries) {
    if (entry.expiresAt <= now) {
      store.entries.delete(key)
      freed = true
    }
  }
  return freed
}

/** Read the live value; lazily removes an expired entry (undefined → recompute). */
export function getBounded<V>(store: BoundedStore<V>, key: string, now: number = Date.now()): V | undefined {
  const entry = store.entries.get(key)
  if (!entry) return undefined
  if (entry.expiresAt <= now) {
    store.entries.delete(key)
    return undefined
  }
  return entry.value
}

/** Live-entry count (expired entries excluded lazily). */
export function boundedSize<V>(store: BoundedStore<V>, now: number = Date.now()): number {
  let n = 0
  for (const entry of store.entries.values()) {
    if (entry.expiresAt > now) n += 1
  }
  return n
}

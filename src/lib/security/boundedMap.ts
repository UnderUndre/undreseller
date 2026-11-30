export interface BoundedEntry<V> {
  value: V
  expiresAt: number
}

export type SetBoundedResult = 'inserted' | 'evicted-expired' | 'overflow'

type KeyLocation = { level: number; tick: number }

type WheelLevel<K extends string> = {
  unit: number
  cursorTick: number
  buckets: Array<Set<K> | undefined>
  mask: bigint
}

export interface BoundedStore<K extends string, V> {
  entries: Map<K, BoundedEntry<V>>
  locations: Map<K, KeyLocation>
  levels: Array<WheelLevel<K>>
}

const BUCKETS = 256
const LEVELS = 6
const SPANS = Array.from({ length: LEVELS }, (_, level) => BUCKETS ** (level + 1))

export function newBoundedStore<V>(): BoundedStore<string, V> {
  return {
    entries: new Map(),
    locations: new Map(),
    levels: Array.from({ length: LEVELS }, (_, level) => ({
      unit: BUCKETS ** level,
      cursorTick: 0,
      buckets: Array.from({ length: BUCKETS }, () => undefined),
      mask: 0n,
    })),
  }
}

function trailingZeros(mask: bigint): number {
  let value = mask
  let count = 0
  while ((value & 1n) === 0n) {
    value >>= 1n
    count += 1
  }
  return count
}

function chooseLevel(remaining: number): number {
  let level = 0
  while (level < LEVELS - 1 && remaining >= SPANS[level]) level += 1
  return level
}

function removeLocation<K extends string, V>(store: BoundedStore<K, V>, key: K): void {
  const location = store.locations.get(key)
  if (!location) return
  const level = store.levels[location.level]
  const bucketIndex = location.tick % BUCKETS
  const bucket = level.buckets[bucketIndex]
  bucket?.delete(key)
  if (bucket?.size === 0) {
    level.buckets[bucketIndex] = undefined
    level.mask &= ~(1n << BigInt(bucketIndex))
  }
  store.locations.delete(key)
}

function schedule<K extends string, V>(store: BoundedStore<K, V>, key: K, entry: BoundedEntry<V>, now: number): void {
  const levelIndex = chooseLevel(entry.expiresAt - now)
  const level = store.levels[levelIndex]
  const tick = Math.floor(Math.ceil(entry.expiresAt) / level.unit)
  const bucketIndex = tick % BUCKETS
  const bucket = (level.buckets[bucketIndex] ??= new Set<K>())
  bucket.add(key)
  level.mask |= 1n << BigInt(bucketIndex)
  store.locations.set(key, { level: levelIndex, tick })
}

function processBucket<K extends string, V>(
  store: BoundedStore<K, V>,
  levelIndex: number,
  bucketIndex: number,
  dueTick: number,
  now: number,
): number {
  const level = store.levels[levelIndex]
  const bucket = level.buckets[bucketIndex]
  if (!bucket) return 0
  let removed = 0
  for (const key of [...bucket]) {
    const location = store.locations.get(key)
    if (!location || location.level !== levelIndex || location.tick > dueTick) continue
    const entry = store.entries.get(key)
    removeLocation(store, key)
    if (!entry || entry.expiresAt <= now) {
      store.entries.delete(key)
      removed += 1
    } else {
      schedule(store, key, entry, now)
    }
  }
  if (bucket.size === 0) {
    level.buckets[bucketIndex] = undefined
    level.mask &= ~(1n << BigInt(bucketIndex))
  }
  return removed
}

function nextOccupiedDistance<K extends string>(level: WheelLevel<K>): number | null {
  const start = level.cursorTick % BUCKETS
  const after = level.mask & ~((1n << BigInt(start + 1)) - 1n)
  if (after !== 0n) return trailingZeros(after) - start
  const before = level.mask & ((1n << BigInt(start + 1)) - 1n)
  if (before !== 0n) return BUCKETS - start + trailingZeros(before)
  return null
}

function advance<K extends string, V>(store: BoundedStore<K, V>, now: number): number {
  let removed = 0
  for (let levelIndex = LEVELS - 1; levelIndex >= 0; levelIndex -= 1) {
    const level = store.levels[levelIndex]
    const targetTick = Math.floor(Math.max(0, now) / level.unit)
    if (targetTick <= level.cursorTick) continue
    const distance = targetTick - level.cursorTick
    if (distance >= BUCKETS) {
      let mask = level.mask
      while (mask !== 0n) {
        const bucketIndex = trailingZeros(mask)
        removed += processBucket(store, levelIndex, bucketIndex, targetTick, now)
        mask &= mask - 1n
      }
    } else {
      let currentTick = level.cursorTick
      let remaining = targetTick - currentTick
      while (remaining > 0) {
        const jump = nextOccupiedDistance(level)
        if (jump === null || jump > remaining) break
        currentTick += jump
        removed += processBucket(store, levelIndex, currentTick % BUCKETS, currentTick, now)
        level.cursorTick = currentTick
        remaining = targetTick - currentTick
      }
    }
    level.cursorTick = targetTick
  }
  return removed
}

export function setBounded<K extends string, V>(
  store: BoundedStore<K, V>,
  key: K,
  value: V,
  expiresAt: number,
  max: number,
  now: number = Date.now(),
): SetBoundedResult {
  if (max <= 0) return 'overflow'
  const removedBefore = advance(store, now)
  const existing = store.entries.get(key)
  if (existing) removeLocation(store, key)

  if (!Number.isFinite(expiresAt) || expiresAt <= now) {
    store.entries.delete(key)
    return 'evicted-expired'
  }

  if (!existing && store.entries.size >= max) return 'overflow'
  const entry = { value, expiresAt }
  store.entries.set(key, entry)
  schedule(store, key, entry, now)
  return removedBefore > 0 || Boolean(existing && existing.expiresAt <= now) ? 'evicted-expired' : 'inserted'
}

export function drainExpired<K extends string, V>(store: BoundedStore<K, V>, now: number): boolean {
  return advance(store, now) > 0
}

export function getBounded<K extends string, V>(
  store: BoundedStore<K, V>,
  key: K,
  now: number = Date.now(),
): V | undefined {
  advance(store, now)
  return store.entries.get(key)?.value
}

export function boundedSize<K extends string, V>(
  store: BoundedStore<K, V>,
  now: number = Date.now(),
): number {
  advance(store, now)
  return store.entries.size
}

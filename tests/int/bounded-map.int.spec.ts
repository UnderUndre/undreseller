import { describe, expect, it } from 'vitest'

import {
  boundedSize,
  drainExpired,
  getBounded,
  newBoundedStore,
  setBounded,
} from '@/lib/security/boundedMap'

describe('T010 bounded map expired-only timing wheel', () => {
  it('enforces cap ±1 and reclaims only expired slots', () => {
    const store = newBoundedStore<number>()
    expect(setBounded(store, 'a', 1, 10, 2, 0)).toBe('inserted')
    expect(setBounded(store, 'b', 2, 20, 2, 0)).toBe('inserted')
    expect(setBounded(store, 'c', 3, 30, 2, 0)).toBe('overflow')
    expect([...store.entries.keys()]).toEqual(['a', 'b'])

    expect(setBounded(store, 'c', 3, 30, 2, 10)).toBe('evicted-expired')
    expect([...store.entries.keys()]).toEqual(['b', 'c'])
  })

  it('drains mixed TTLs independently of insertion order', () => {
    const store = newBoundedStore<number>()
    setBounded(store, 'long', 1, 20, 10, 0)
    setBounded(store, 'short', 2, 10, 10, 0)

    expect(drainExpired(store, 10)).toBe(true)
    expect(getBounded(store, 'short', 10)).toBeUndefined()
    expect(getBounded(store, 'long', 10)).toBe(1)
    expect(drainExpired(store, 20)).toBe(true)
    expect(boundedSize(store, 20)).toBe(0)
  })

  it('re-buckets a live entry when its coarse bucket becomes due', () => {
    const store = newBoundedStore<number>()
    setBounded(store, 'a', 1, 257, 10, 0)

    expect(drainExpired(store, 256)).toBe(false)
    expect(getBounded(store, 'a', 256)).toBe(1)
    expect(drainExpired(store, 257)).toBe(true)
    expect(getBounded(store, 'a', 257)).toBeUndefined()
  })

  it('does not mutate a full live map on overflow', () => {
    const store = newBoundedStore<number>()
    setBounded(store, 'a', 1, 100, 2, 0)
    setBounded(store, 'b', 2, 200, 2, 0)
    const entriesBefore = JSON.stringify([...store.entries])
    const locationsBefore = JSON.stringify([...store.locations])
    const masksBefore = store.levels.map((level) => level.mask.toString())

    expect(setBounded(store, 'flood', 3, 300, 2, 50)).toBe('overflow')
    expect(JSON.stringify([...store.entries])).toBe(entriesBefore)
    expect(JSON.stringify([...store.locations])).toBe(locationsBefore)
    expect(store.levels.map((level) => level.mask.toString())).toEqual(masksBefore)
  })

  it('updates a live key without resetting unrelated windows', () => {
    const store = newBoundedStore<number>()
    setBounded(store, 'a', 1, 10, 3, 0)
    setBounded(store, 'b', 2, 100, 3, 0)
    expect(setBounded(store, 'a', 9, 30, 3, 5)).toBe('inserted')

    expect(drainExpired(store, 10)).toBe(false)
    expect(getBounded(store, 'a', 10)).toBe(9)
    expect(getBounded(store, 'b', 10)).toBe(2)
    expect(drainExpired(store, 30)).toBe(true)
    expect(getBounded(store, 'b', 30)).toBe(2)
  })

  it('jumps across sparse idle time without expiring a distant live key', () => {
    const store = newBoundedStore<number>()
    setBounded(store, 'near', 1, 10, 10, 0)
    setBounded(store, 'far', 2, 1_000_000, 10, 0)

    expect(drainExpired(store, 500_000)).toBe(true)
    expect(getBounded(store, 'near', 500_000)).toBeUndefined()
    expect(getBounded(store, 'far', 500_000)).toBe(2)
    expect(drainExpired(store, 1_000_000)).toBe(true)
    expect(boundedSize(store, 1_000_000)).toBe(0)
  })

  it('an unrelated flood cannot evict or reset an active key', () => {
    const store = newBoundedStore<number>()
    setBounded(store, 'active', 1, 100, 3, 0)
    setBounded(store, 'flood-1', 2, 50, 3, 0)
    setBounded(store, 'flood-2', 3, 50, 3, 0)

    expect(setBounded(store, 'flood-3', 4, 50, 3, 10)).toBe('overflow')
    expect(drainExpired(store, 60)).toBe(true)
    expect(getBounded(store, 'active', 60)).toBe(1)
    expect(drainExpired(store, 100)).toBe(true)
  })

  it('never occupies a slot for dead-on-arrival entries', () => {
    const store = newBoundedStore<number>()
    expect(setBounded(store, 'dead', 1, 0, 1, 0)).toBe('evicted-expired')
    expect(store.entries.size).toBe(0)
    expect(setBounded(store, 'live', 2, 1, 1, 0)).toBe('inserted')
  })

  it('expires at equality and after a long multi-revolution jump', () => {
    const store = newBoundedStore<number>()
    setBounded(store, 'a', 1, 256, 2, 0)
    setBounded(store, 'b', 2, 257, 2, 0)

    expect(drainExpired(store, 256)).toBe(true)
    expect(getBounded(store, 'a', 256)).toBeUndefined()
    expect(getBounded(store, 'b', 256)).toBe(2)
    expect(drainExpired(store, 1_000_000)).toBe(true)
    expect(boundedSize(store, 1_000_000)).toBe(0)
  })

  it('matches a reference map across deterministic mixed TTL operations', () => {
    const store = newBoundedStore<number>()
    const reference = new Map<string, { value: number; expiresAt: number }>()
    let seed = 0x17
    let now = 0
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0x1_0000_0000
    }

    for (let index = 0; index < 2_000; index += 1) {
      now += Math.floor(random() * 500)
      for (const [key, entry] of reference) {
        if (entry.expiresAt <= now) reference.delete(key)
      }
      const key = `k${Math.floor(random() * 40)}`
      if (random() < 0.7) {
        const value = index
        const expiresAt = now + 1 + Math.floor(random() * 100_000)
        setBounded(store, key, value, expiresAt, 10_000, now)
        reference.set(key, { value, expiresAt })
      } else {
        expect(getBounded(store, key, now)).toBe(reference.get(key)?.value)
      }
      const actualKeys = [...store.entries.keys()].sort()
      const expectedKeys = [...reference.keys()].sort()
      const extraKeys = actualKeys.filter((entry) => !expectedKeys.includes(entry))
      const extraDetail = extraKeys
        .map((key) => `${key}=${JSON.stringify(store.entries.get(key))}@${JSON.stringify(store.locations.get(key))}`)
        .join(';')
      expect(
        boundedSize(store, now),
        `size mismatch at op ${index}, now=${now}, extra=${extraDetail}`,
      ).toBe(reference.size)
      expect(actualKeys, `keys mismatch at op ${index}, now=${now}`).toEqual(expectedKeys)
    }
  })
})

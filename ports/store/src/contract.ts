import { afterEach, describe, expect, test } from 'bun:test'
import type { LogStore, StoredEvent } from './index.ts'

export interface StoreFixture {
  store: LogStore
  /** A new store object over the same data, as after a restart. Omit when the backend keeps nothing. */
  reopen?: () => LogStore
  cleanup: () => Promise<void> | void
}

const ev = (n: number): StoredEvent => ({ type: 'test:event', n })

/** Every log store adapter must pass this suite (see the log store port card). */
export function runStoreContract(name: string, make: () => Promise<StoreFixture> | StoreFixture): void {
  describe(`log store contract: ${name}`, () => {
    const open: StoreFixture[] = []
    const fresh = async () => {
      const fixture = await make()
      open.push(fixture)
      return fixture
    }
    afterEach(async () => {
      for (const fixture of open.splice(0)) await fixture.cleanup()
    })

    test('an empty store reads no event and stays at position 0', async () => {
      const { store } = await fresh()
      expect(await store.read()).toEqual({ events: [], next: 0 })
    })

    test('appended events read back in order, and append returns the position after them', async () => {
      const { store } = await fresh()
      expect(await store.append([ev(1), ev(2)])).toBe(2)
      expect(await store.append([ev(3)])).toBe(3)
      expect(await store.read()).toEqual({ events: [ev(1), ev(2), ev(3)], next: 3 })
    })

    test('a read from a position returns only the events after it', async () => {
      const { store } = await fresh()
      await store.append([ev(1), ev(2), ev(3)])
      expect(await store.read(1)).toEqual({ events: [ev(2), ev(3)], next: 3 })
      expect(await store.read(3)).toEqual({ events: [], next: 3 })
    })

    test('a read from past the end returns nothing and reports the end', async () => {
      const { store } = await fresh()
      await store.append([ev(1)])
      expect(await store.read(10)).toEqual({ events: [], next: 1 })
    })

    test('an append of no event changes nothing', async () => {
      const { store } = await fresh()
      await store.append([ev(1)])
      expect(await store.append([])).toBe(1)
      expect((await store.read()).events).toEqual([ev(1)])
    })

    test('an append that fails on one event keeps none of them', async () => {
      const { store } = await fresh()
      await store.append([ev(1)])
      const unwritable = { type: 'test:bad', n: 10n } as unknown as StoredEvent
      await expect(store.append([ev(2), unwritable, ev(3)])).rejects.toThrow()
      expect(await store.read()).toEqual({ events: [ev(1)], next: 1 })
      expect(await store.append([ev(4)])).toBe(2)
    })

    test('nested event data comes back equal', async () => {
      const { store } = await fresh()
      const event: StoredEvent = { type: 'test:nested', list: [1, { a: 'é\n"x"' }], none: null }
      await store.append([event])
      expect((await store.read()).events).toEqual([event])
    })

    test('events outlive the store object that wrote them', async () => {
      const fixture = await fresh()
      if (!fixture.reopen) return
      await fixture.store.append([ev(1), ev(2)])
      const again = fixture.reopen()
      expect(await again.read()).toEqual({ events: [ev(1), ev(2)], next: 2 })
      expect(await again.append([ev(3)])).toBe(3)
    })
  })
}

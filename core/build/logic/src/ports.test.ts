import { expect, test } from 'bun:test'
import { freeRange, poolRanges } from './ports.ts'

const pool = { first: 41000, last: 41299, size: 100 }

test('a pool is split into ranges of the given size, and a part range at the end is left out', () => {
  expect(poolRanges(pool)).toEqual([
    { first: 41000, last: 41099 },
    { first: 41100, last: 41199 },
    { first: 41200, last: 41299 },
  ])
  expect(poolRanges({ first: 1, last: 250, size: 100 })).toHaveLength(2)
})

test('a pool that cannot be read holds no range', () => {
  expect(poolRanges({ first: 5, last: 1, size: 10 })).toEqual([])
  expect(poolRanges({ first: 1, last: 10, size: 0 })).toEqual([])
  expect(poolRanges({ first: 1.5, last: 10, size: 2 })).toEqual([])
})

test('the free range is the first one no live tree holds, and none is free when all are held', () => {
  expect(freeRange(pool, new Set())).toEqual({ first: 41000, last: 41099 })
  expect(freeRange(pool, new Set([41000, 41200]))).toEqual({ first: 41100, last: 41199 })
  expect(freeRange(pool, new Set([41000, 41100, 41200]))).toBeUndefined()
})

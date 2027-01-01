import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { FOLD_CARD, FOLD_PANEL_CARD, foldCount, foldMedian } from '../web/fold-stats.js'
import { fold } from './fold.ts'
import { readEvents } from './log.ts'

describe('fold statistics', () => {
  test('single folds give the plain median', () => {
    expect(foldMedian([{ ms: 3 }, { ms: 1 }, { ms: 2 }])).toBe(2)
    expect(foldMedian([{ ms: 4 }, { ms: 1 }, { ms: 2 }, { ms: 3 }])).toBe(2.5)
  })

  test('a summary weighs as many folds as it holds', () => {
    const rows = [{ ms: 20, n: 98 }, { ms: 300 }, { ms: 400 }]
    expect(foldCount(rows)).toBe(100)
    expect(foldMedian(rows)).toBe(20)
  })

  test('no row gives no median', () => {
    expect(foldMedian([])).toBeNull()
    expect(foldCount([])).toBe(0)
  })
})

// The gauge and the panel name cards of this repository's own map. A card that is renamed or
// removed takes the gauge off the screen with no error, so this reads the tracked log.
describe('the cards of the fold gauge', () => {
  const g = fold(readEvents(join(import.meta.dir, '..', '.werk', 'log.jsonl')))

  test('the map holds them as accepted cards', () => {
    for (const id of [FOLD_CARD, FOLD_PANEL_CARD]) expect([id, g.nodes.has(id) && !g.proposed.has(id)]).toEqual([id, true])
  })

  test('the gauge card holds a metric kill criterion', () => {
    expect(g.nodes.get(FOLD_CARD)?.kill?.some((k) => k.form === 'metric')).toBe(true)
  })
})

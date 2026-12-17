import { expect, test } from 'bun:test'
import { accept, add, event, fold } from './events/testkit.ts'
import { editDistance, missingCard, nearestCards } from './missing.ts'
import { headerIndex } from './header-index.ts'

const shop = () => [
  add('pay-retries'),
  accept('pay-retries'),
  add('pay-retry', { title: 'Retry a payment' }),
  accept('pay-retry'),
  add('child', { parent: 'pay-retry' }),
  accept('child'),
]
const remove = (id: string, at: string) => ({ ...event('map:removed', { id, reparent: false }), at })

test('the edit distance counts single-character edits and ignores case', () => {
  expect(editDistance('pay-retri', 'pay-retries')).toBe(2)
  expect(editDistance('Same', 'same')).toBe(0)
  expect(editDistance('', 'abc')).toBe(3)
})

test('an unknown id lists the three nearest cards, nearest first', () => {
  const state = fold(...shop(), add('payment'), accept('payment'), add('zzz'), accept('zzz'))
  const missing = missingCard(state, 'pay-retri')
  expect(missing.kind).toBe('unknown')
  if (missing.kind !== 'unknown') return
  expect(missing.nearest.map((node) => node.id)).toEqual(['pay-retry', 'pay-retries', 'payment'])
})

test('a proposed card is never listed, and a map with few cards lists what it has', () => {
  const state = fold(add('only'), accept('only'), add('ghost'))
  const ids = nearestCards(headerIndex(state), 'ghos').map((node) => node.id)
  expect(ids).not.toContain('ghost')
  expect(ids.sort()).toEqual(['how', 'only', 'what'])
  expect(nearestCards([], 'x')).toEqual([])
})

test('a removed card keeps its last title and the date of its removal', () => {
  const state = fold(...shop(), remove('pay-retry', '2026-11-03T10:00:00Z'))
  expect(missingCard(state, 'pay-retry')).toEqual({ kind: 'removed', id: 'pay-retry', title: 'Retry a payment', at: '2026-11-03T10:00:00Z' })
})

test('a card that went out with its parent carries the date of the removal that took it', () => {
  const state = fold(...shop(), remove('pay-retry', '2026-11-03T10:00:00Z'))
  expect(missingCard(state, 'child')).toMatchObject({ kind: 'removed', at: '2026-11-03T10:00:00Z' })
})

test('a restored card is back in the map, so it is not missing as removed', () => {
  const state = fold(...shop(), remove('pay-retry', '2026-11-03T10:00:00Z'), event('map:restored', { id: 'pay-retry' }))
  expect(missingCard(state, 'pay-retry').kind).toBe('unknown')
})

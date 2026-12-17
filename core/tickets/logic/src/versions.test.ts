import { expect, test } from 'bun:test'
import { cardVersions } from './versions.ts'

test('a card version is the position of its latest change that counts, and 0 when none does', () => {
  const events = [
    { type: 'map:node-added', id: 'a' },
    { type: 'map:retitled', id: 'a' },
    { type: 'map:noted', id: 'a' },
    { type: 'map:edited', id: 'b', why: 'w' },
    { type: 'map:moved', id: 'b' },
  ]
  expect(cardVersions(events, ['a', 'b', 'c'])).toEqual({ a: 2, b: 4, c: 0 })
})

test('a status change, a removal and a restore count', () => {
  const events = [
    { type: 'map:status-set', id: 'a' },
    { type: 'map:removed', id: 'a' },
    { type: 'map:restored', id: 'a' },
  ]
  expect(cardVersions(events, ['a']).a).toBe(3)
})

test('an edit of a setting and an edit of the words differ, and only the words count', () => {
  expect(cardVersions([{ type: 'map:edited', id: 'a', who: 'me' }], ['a']).a).toBe(0)
  expect(cardVersions([{ type: 'map:edited', id: 'a', body: 'x' }], ['a']).a).toBe(1)
})

test('only a depends_on link counts, for the card the link leaves', () => {
  const events = [
    { type: 'map:linked', from: 'a', to: 'b', link: 'depends_on' },
    { type: 'map:linked', from: 'a', to: 'c', link: 'supported_by' },
    { type: 'map:unlinked', from: 'b', to: 'a', link: 'depends_on' },
  ]
  expect(cardVersions(events, ['a', 'b', 'c'])).toEqual({ a: 1, b: 3, c: 0 })
})

test('a change with no card id counts for no card', () => {
  expect(cardVersions([{ type: 'map:retitled' }, { type: 'map:linked', link: 'depends_on' }], ['a'])).toEqual({ a: 0 })
})

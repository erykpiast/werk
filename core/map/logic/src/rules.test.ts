import { expect, test } from 'bun:test'
import { rootEvents } from './create.ts'
import { foldEvents } from './fold.ts'
import { createMapRegistry } from './rules.ts'

test('a root card folds as a decided card with no parent and no words beyond its title', () => {
  const map = foldEvents(rootEvents('shop', 'test', '2026-01-01T00:00:00Z'), createMapRegistry())
  expect(map.order).toEqual(['what', 'how'])
  expect(map.cards.get('what')).toEqual({
    id: 'what',
    kind: 'card',
    title: 'What shop does',
    why: '',
    body: '',
    status: 'decided',
    parent: null,
  })
})

test('the map registry holds a rule for each map event type', () => {
  expect(createMapRegistry().types()).toEqual(['map:root-added'])
})

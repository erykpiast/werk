import { expect, test } from 'bun:test'
import { rootEvents } from './create.ts'
import { foldEvents } from './fold.ts'
import { createMapRegistry } from './rules.ts'

test('a root card folds as a real decided card with no parent and no words beyond its title', () => {
  const map = foldEvents(rootEvents('shop', 'test', '2026-01-01T00:00:00Z'), createMapRegistry())
  expect(map.order).toEqual(['what', 'how'])
  expect(map.cards.get('what')).toEqual({
    id: 'what',
    kind: 'card',
    title: 'What shop does',
    why: '',
    body: '',
    status: 'decided',
    who: null,
    parent: null,
    ghost: false,
    whyNot: '',
    url: '',
    finding: '',
    noBasis: '',
    unchallenged: '',
    kills: [],
    pending: null,
    pointer: null,
  })
})

test('the map registry holds a rule for each map event type, and every type starts with map:', () => {
  const types = createMapRegistry().types()
  expect(types).toEqual([
    'map:root-added',
    'map:node-added',
    'map:noted',
    'map:excerpt-quoted',
    'map:linked',
    'map:unlinked',
    'map:moved',
    'map:retitled',
    'map:edited',
    'map:accepted',
    'map:discarded',
    'map:status-set',
    'map:reopened',
    'map:rederived',
    'map:kill-added',
    'map:kill-cleared',
    'map:kill-state-set',
    'map:proposed',
    'map:proposal-discarded',
    'map:removal-proposed',
    'map:removal-discarded',
    'map:removed',
    'map:restored',
  ])
  expect(types.every((type) => type.startsWith('map:'))).toBe(true)
})

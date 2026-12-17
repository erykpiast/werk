import { expect, test } from 'bun:test'
import { add, asideOf, event, fold, link } from './testkit.ts'

const kill = (fields: Record<string, unknown>) => event('map:kill-added', { id: 'x', ...fields })

test('a clear drops every criterion of a card that is not decided, and is refused on a decided card', () => {
  const clear = event('map:kill-cleared', { id: 'x' })
  expect(fold(add('x'), kill({ form: 'revisit' }), clear).cards.get('x')?.kills).toEqual([])
  const decided = [
    add('x'),
    event('map:edited', { id: 'x', who: 'me' }),
    kill({ form: 'revisit' }),
    event('map:status-set', { id: 'x', status: 'decided' }),
  ]
  expect(asideOf(...decided, clear)[0]).toContain('is decided and needs a kill criterion')
  expect(asideOf(event('map:kill-cleared', { id: 'nope' }))[0]).toContain('no card #nope')
  expect(fold(...decided, kill({ form: 'manual', text: 'later' })).cards.get('x')?.kills).toHaveLength(2)
})

import { expect, test } from 'bun:test'
import { accept, add, asideOf, event, fold, link } from './testkit.ts'

const status = (id: string, to: string) => event('map:status-set', { id, status: to })
const kill = event('map:kill-added', { id: 'x', form: 'revisit' })
const me = event('map:edited', { id: 'x', who: 'me' })
const ready = [add('x'), me, kill]

test('a card that passes the decide check becomes decided, and its words stay', () => {
  const card = fold(...ready, status('x', 'decided')).cards.get('x')
  expect(card).toMatchObject({ status: 'decided', title: 'X', ghost: true })
})

test('a bare card is refused once with every missing fact', () => {
  const [line] = asideOf(add('x'), status('x', 'decided'))
  expect(line).toContain('#x cannot be decided: 3 facts are missing')
  expect(line).toContain('- who:')
  expect(line).toContain('- option:')
  expect(line).toContain('- kill:')
})

test('a card whose depends_on target is open is refused and the refusal names the target', () => {
  const [line] = asideOf(add('t'), ...ready, link('x', 't', 'depends_on', 'takes T'), status('x', 'decided'))
  expect(line).toContain('#t (open)')
})

test('a ghost with a held decided basis is decided before its accept, and the accept commits it decided', () => {
  const t = [
    add('t'),
    accept('t'),
    event('map:edited', { id: 't', who: 'me' }),
    event('map:kill-added', { id: 't', form: 'revisit' }),
    status('t', 'decided'),
  ]
  const events = [...t, ...ready, link('x', 't', 'depends_on', 'takes T'), status('x', 'decided')]
  expect(asideOf(...events)).toEqual([])
  const done = fold(...events, accept('x'))
  expect(done.setAside).toEqual([])
  expect(done.cards.get('x')).toMatchObject({ status: 'decided', ghost: false })
})

test('the accept of a card decided as a ghost is refused when its option is still a ghost', () => {
  const option = add('o', { kind: 'option', parent: null })
  const events = [add('x'), event('map:edited', { id: 'x', who: 'you' }), kill, option, link('o', 'x', 'alternative_to'), status('x', 'decided')]
  expect(asideOf(...events)).toEqual([])
  const [line] = asideOf(...events, accept('x'))
  expect(line).toContain('was decided as a ghost and does not hold once real')
  expect(asideOf(...events, accept('o'), accept('x'))).toEqual([])
})

test('open and proto moves work on an open card, and an unknown status or card is refused', () => {
  expect(fold(add('x'), status('x', 'proto')).cards.get('x')?.status).toBe('proto')
  expect(asideOf(add('x'), status('x', 'open'))[0]).toContain('already open')
  expect(asideOf(add('x'), status('x', 'done'))[0]).toContain('open, proto or decided')
  expect(asideOf(status('nope', 'proto'))[0]).toContain('no card #nope')
  expect(asideOf(status('what', 'proto'))[0]).toContain('top card')
})

test('a decided card does not move back with a status change', () => {
  expect(asideOf(...ready, status('x', 'decided'), status('x', 'open'))[0]).toContain('reopened with a reason')
})

import { expect, test } from 'bun:test'
import { decideCheck, formatMissing } from './decide.ts'
import { accept, add, event, fold, link } from './events/testkit.ts'

const kill = (id: string, fields: Record<string, unknown> = {}) =>
  event('map:kill-added', {
    id,
    form: 'revisit',
    source: '',
    metric: '',
    threshold: '',
    window: '',
    minSample: 0,
    text: '',
    reason: '',
    reviewDate: '',
    fallback: '',
    ...fields,
  })
const facts = (...events: ReturnType<typeof event>[]) => decideCheck(fold(...events), 'x').map((m) => m.fact)

test('a bare card under an open parent is missing all four facts, in the order who, basis, option, kill', () => {
  expect(facts(add('p'), accept('p'), add('x', { parent: 'p' }))).toEqual(['who', 'basis', 'option', 'kill'])
})

test('a bare card under a decided parent has a basis, so three facts are missing', () => {
  expect(facts(add('x'))).toEqual(['who', 'option', 'kill'])
})

test('every missing fact names a command with the card id filled in', () => {
  const missing = decideCheck(fold(add('p'), add('x', { parent: 'p' })), 'x')
  const text = formatMissing('x', missing)
  expect(text).toContain('#x cannot be decided: 4 facts are missing')
  for (const line of [
    'werk edit x --who you',
    'werk edit x --who me',
    'werk edit x --unchallenged',
    'werk kill x --form metric',
    'werk kill x --form manual',
    'werk kill x --form no-metric',
    'werk kill x --form revisit',
    'werk add x:opt0 --kind option',
  ])
    expect(text).toContain(line)
  expect(text).toContain('waits on its basis #p (open)')
})

test('a card decided by me or by a prototype needs no option, and one decided by you does', () => {
  expect(facts(add('x', { who: 'me' }))).toEqual(['kill'])
  expect(facts(add('x', { who: 'prototype' }))).toEqual(['kill'])
  expect(facts(add('x', { who: 'you' }))).toEqual(['option', 'kill'])
})

test('an option or an unchallenged statement satisfies the option fact', () => {
  const option = add('x:opt0', { kind: 'option', parent: null })
  expect(facts(add('x', { who: 'you' }), option, link('x:opt0', 'x', 'alternative_to'))).toEqual(['kill'])
  expect(facts(add('x', { who: 'you', unchallenged: 'nothing else fits' }))).toEqual(['kill'])
})

test('a real card counts only real options, and a ghost counts held ones', () => {
  const option = add('x:opt0', { kind: 'option', parent: null })
  const events = [add('x', { who: 'you' }), accept('x'), option, link('x:opt0', 'x', 'alternative_to')]
  expect(facts(...events)).toEqual(['option', 'kill'])
  expect(facts(...events, accept('x:opt0'))).toEqual(['kill'])
})

test('a kill criterion satisfies the kill fact, and the first rejected option is the fallback in every kill command', () => {
  expect(facts(add('x', { who: 'me' }), kill('x'))).toEqual([])
  const events = [add('x'), add('x:opt0', { kind: 'option', parent: null }), link('x:opt0', 'x', 'alternative_to')]
  const text = formatMissing('x', decideCheck(fold(...events), 'x'))
  expect(text).toContain('werk kill x --form revisit --fallback x:opt0')
  expect(text).toContain('--form manual --text "" --fallback x:opt0')
})

test('a depends_on target that is open is named as the basis the card waits on', () => {
  const missing = decideCheck(fold(add('t'), add('x', { who: 'me' }), link('x', 't', 'depends_on', 'it takes T')), 'x')
  expect(missing.find((m) => m.fact === 'basis')?.problem).toContain('#t (open)')
})

test('a stale basis breaks the basis and a paused one still holds', () => {
  const state = fold(add('t'), accept('t'), add('x', { who: 'me' }), link('x', 't', 'depends_on', 'it takes T'))
  state.cards.get('t')!.status = 'decided'
  expect(decideCheck(state, 'x').map((m) => m.fact)).toEqual(['kill'])
  expect(decideCheck(state, 'x', { stale: new Set(['t']) })[0]?.problem).toContain('#t (stale)')
  expect(decideCheck(state, 'x', { paused: new Set(['t']) }).map((m) => m.fact)).toEqual(['kill'])
})

test('a card with no basis is missing it unless the card waives it with a reason', () => {
  const orphan = () => {
    const state = fold(add('x'))
    const card = state.cards.get('x')
    if (card) card.parent = null
    return state
  }
  const state = orphan()
  expect(decideCheck(state, 'x').find((m) => m.fact === 'basis')?.fixes[1]).toContain('werk edit x --no-basis')
  const waived = orphan()
  const card = waived.cards.get('x')
  if (card) card.noBasis = 'a top card'
  expect(decideCheck(waived, 'x').map((m) => m.fact)).toEqual(['who', 'option', 'kill'])
})

test('a card that is not in the map has nothing missing', () => {
  expect(decideCheck(fold(), 'nope')).toEqual([])
})

test('a ghost counts held links as basis, and a real card does not count a link to a ghost', () => {
  const t = [add('t')]
  const ghost = decideCheck(fold(...t, add('x', { who: 'me' }), link('x', 't', 'depends_on', 'takes T')), 'x')
  expect(ghost.find((m) => m.fact === 'basis')?.problem).toContain('#t')
  const real = fold(...t, add('x', { who: 'me' }), accept('x'), link('x', 't', 'depends_on', 'takes T'))
  expect(decideCheck(real, 'x').map((m) => m.fact)).toEqual(['kill'])
})

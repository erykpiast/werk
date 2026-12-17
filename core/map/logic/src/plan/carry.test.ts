import { expect, test } from 'bun:test'
import type { Plan } from '../events.ts'
import { accept, add, fold, link } from '../events/testkit.ts'
import { planAccept, planDiscard } from './carry.ts'

const option = (id: string) => add(id, { kind: 'option', parent: null, whyNot: 'Lost.' })
const source = (id: string) => add(id, { kind: 'source', parent: null, finding: 'Found.' })
const ids = (plan: Plan) => plan.events.map((e) => e.id)

// The example of the carry rule: C has an option, a source T that only it cites and a source S that D cites too.
const example = () =>
  fold(
    add('c'),
    add('d'),
    option('c:opt0'),
    source('t'),
    source('s'),
    link('c:opt0', 'c', 'alternative_to'),
    link('c', 't', 'supported_by'),
    link('c', 's', 'supported_by'),
    link('d', 's', 'supported_by'),
  )

test('an accept of a ghost card also takes its ghost options and sources, and never a ghost it depends on', () => {
  const state = fold(
    add('c'),
    add('dep'),
    option('o'),
    source('s'),
    link('o', 'c', 'alternative_to'),
    link('c', 's', 'supported_by'),
    link('c', 'dep', 'depends_on', 'r'),
  )
  expect(ids(planAccept(state, { id: '#c' }))).toEqual(['c', 'o', 's'])
})

test('an accept of a ghost child of a ghost parent takes the parent first, up to the first real card', () => {
  const state = fold(add('p'), add('c', { parent: 'p' }), add('g', { parent: 'c' }), accept('p'), add('r'))
  expect(ids(planAccept(state, { id: 'g' }))).toEqual(['c', 'g'])
  expect(ids(planAccept(fold(add('p'), add('c', { parent: 'p' })), { id: 'c' }))).toEqual(['p', 'c'])
})

test('an accept of a ghost option or source takes only that node, and an accept of a real or missing node names it for the check to refuse', () => {
  expect(ids(planAccept(example(), { id: 'c:opt0' }))).toEqual(['c:opt0'])
  expect(ids(planAccept(example(), { id: 'what' }))).toEqual(['what'])
  expect(ids(planAccept(example(), { id: 'nope' }))).toEqual(['nope'])
})

test('a card that carries a real option or source takes only its ghosts', () => {
  const state = fold(add('c'), option('o'), source('s'), accept('o'), link('o', 'c', 'alternative_to'), link('c', 's', 'supported_by'))
  expect(ids(planAccept(state, { id: 'c' }))).toEqual(['c', 's'])
})

test('a discard drops the card with its ghost option and the source only it cites, and keeps a source that another card cites', () => {
  expect(ids(planDiscard(example(), { id: 'c' }))).toEqual(['c:opt0', 't', 'c'])
})

test('a discard of a card drops its ghost descendants, deepest first, and a real node is never dropped', () => {
  const state = fold(add('p'), add('c', { parent: 'p' }), add('g', { parent: 'c' }), add('real', { parent: 'p' }), accept('p'), accept('real'))
  // p is real here, so c is the top of the ghost subtree.
  expect(ids(planDiscard(state, { id: 'c' }))).toEqual(['g', 'c'])
  const withReal = fold(add('p'), add('c', { parent: 'p' }), add('x', { parent: 'p' }))
  expect(ids(planDiscard(withReal, { id: 'p' }))).toEqual(['c', 'x', 'p'])
})

test('a discard of a source or an option drops only that node, and an unknown id is named for the check to refuse', () => {
  expect(ids(planDiscard(example(), { id: 's' }))).toEqual(['s'])
  expect(ids(planDiscard(example(), { id: 'nope' }))).toEqual(['nope'])
})

test('a source stays when a real card cites it, and goes when the only card left cites it no more', () => {
  const state = fold(add('c'), add('d'), source('s'), link('c', 's', 'supported_by'), link('d', 's', 'supported_by'), accept('d'))
  expect(ids(planDiscard(state, { id: 'c' }))).toEqual(['c'])
  expect(planDiscard(state, { id: 'c' }).lines).toEqual(['discarded #c'])
})

test('a card decided as a ghost is accepted after its ghost option, so the decide check sees the option as real', () => {
  const state = fold(add('x', { who: 'you' }), add('o', { kind: 'option', parent: null }), link('o', 'x', 'alternative_to'))
  const card = state.cards.get('x')
  if (card) card.status = 'decided'
  expect(planAccept(state, { id: 'x' }).events).toEqual([
    { type: 'map:accepted', id: 'o' },
    { type: 'map:accepted', id: 'x' },
  ])
})

test('an accept of a pending change of words is one accepted event, and a discard of it is one proposal-discarded event', () => {
  const open = fold(add('a'), accept('a'), { type: 'map:proposed', at: 'x', actor: 'x', id: 'a', why: 'New.' })
  expect(planAccept(open, { id: 'a' })).toEqual({ events: [{ type: 'map:accepted', id: 'a' }], lines: ['accepted the change to #a'] })
  expect(planDiscard(open, { id: 'a' }).events).toEqual([{ type: 'map:proposal-discarded', id: 'a' }])
})

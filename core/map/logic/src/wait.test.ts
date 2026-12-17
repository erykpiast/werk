import { expect, test } from 'bun:test'
import { accept, add, fold, link } from './events/testkit.ts'
import { basisOf, brokenBasis, waitsOn } from './wait.ts'

const decide = (state: ReturnType<typeof fold>, id: string) => {
  const card = state.cards.get(id)
  if (card) card.status = 'decided'
}

test('the basis of a card is its parent and its depends_on targets, each once', () => {
  const state = fold(add('t'), add('x'), link('x', 't', 'depends_on', 'takes T'), link('x', 't', 'depends_on', 'takes T again'))
  expect(basisOf(state, 'x')).toEqual(['what', 't'])
  expect(basisOf(state, 'what')).toEqual([])
  expect(basisOf(state, 'nope')).toEqual([])
})

test('a real card leaves a held link out of its basis, and a ghost keeps it', () => {
  const state = fold(add('t'), add('x'), accept('x'), link('x', 't', 'depends_on', 'takes T'))
  expect(basisOf(state, 'x')).toEqual(['what'])
  const ghost = fold(add('t'), add('x'), link('x', 't', 'depends_on', 'takes T'))
  expect(basisOf(ghost, 'x')).toEqual(['what', 't'])
})

test('a basis card that is open, proto or stale is broken, and a decided or paused one holds', () => {
  const state = fold(
    add('t'),
    add('u', { status: 'proto' }),
    add('v'),
    add('x'),
    link('x', 't', 'depends_on', 'a'),
    link('x', 'u', 'depends_on', 'b'),
    link('x', 'v', 'depends_on', 'c'),
  )
  decide(state, 'v')
  expect(brokenBasis(state, 'x')).toEqual(['t', 'u'])
  expect(brokenBasis(state, 'x', { stale: new Set(['v']) })).toEqual(['t', 'u', 'v'])
  expect(brokenBasis(state, 'x', { paused: new Set(['v']) })).toEqual(['t', 'u'])
})

test('a card waits only while it is not decided, carries no mark and has a broken basis', () => {
  const state = fold(add('t'), add('x'), link('x', 't', 'depends_on', 'takes T'))
  expect(waitsOn(state, 'x')).toEqual(['t'])
  expect(waitsOn(state, 'x', { stale: new Set(['x']) })).toEqual([])
  expect(waitsOn(state, 'x', { paused: new Set(['x']) })).toEqual([])
  expect(waitsOn(state, 'nope')).toEqual([])
  decide(state, 't')
  expect(waitsOn(state, 'x')).toEqual([])
  decide(state, 'x')
  expect(waitsOn(state, 'x', { stale: new Set(['t']) })).toEqual([])
})

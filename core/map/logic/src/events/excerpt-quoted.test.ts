import { expect, test } from 'bun:test'
import { planQuote } from '../plan/quote.ts'
import { accept, add, asideOf, event, fold } from './testkit.ts'

const pointer = { conversation: 'chat', session: 's1', message: 4, start: 3, end: 14, speaker: 'person', time: '2026-01-01T00:00:00Z' }
const quoted = (fields: Record<string, unknown> = {}, over: Record<string, unknown> = {}) =>
  event('map:excerpt-quoted', { id: 'x:ex1', cite: 'x', text: 'pick a grid', pointer: { ...pointer, ...over }, ...fields })

test('a quote folds an excerpt ghost, decided from the start, with its pointer and a held link from the citing card', () => {
  const map = fold(add('x'), quoted())
  expect(map.setAside).toEqual([])
  expect(map.cards.get('x:ex1')).toMatchObject({ kind: 'excerpt', title: 'pick a grid', status: 'decided', ghost: true, parent: null, pointer })
  expect(map.links).toEqual([{ from: 'x', to: 'x:ex1', type: 'supported_by', why: '' }])
})

test('an event with a taken id, a bad id, a missing card or a non-card cite is set aside', () => {
  expect(asideOf(add('x'), quoted(), quoted())[0]).toContain('#x:ex1 is taken')
  expect(asideOf(add('x'), quoted({ id: 'y:ex1' }))[0]).toContain("the citing card's id, a colon, ex and a number")
  expect(asideOf(add('x'), quoted({ id: 'x:exa' }))[0]).toContain('is not one')
  expect(asideOf(quoted())[0]).toContain('no card #x')
  expect(asideOf(add('o', { kind: 'option', parent: null }), quoted({ id: 'o:ex1', cite: 'o' }))[0]).toContain('only a card cites')
})

test('a malformed pointer part is set aside, and so is a span whose length differs from its words', () => {
  const bad = (over: Record<string, unknown>) => asideOf(add('x'), quoted({}, over))[0] ?? ''
  expect(bad({ conversation: '' })).toContain('the conversation')
  expect(bad({ session: '' })).toContain('session')
  expect(bad({ message: -1 })).toContain('message position')
  expect(bad({ message: 1.5 })).toContain('message position')
  expect(bad({ start: 5, end: 5 })).toContain('span')
  expect(bad({ speaker: 'tool' })).toContain('speaker')
  expect(bad({ time: '' })).toContain('time')
  expect(bad({ end: 15 })).toContain('as long as its words')
  expect(asideOf(add('x'), quoted({ text: '' }))[0]).toContain('holds words')
  expect(asideOf(add('x'), quoted({ pointer: null }))[0]).toContain('pointer is missing')
})

test('accepting the citing card accepts the excerpt with it, and the link goes live', () => {
  const map = fold(add('x'), quoted(), ...planAccept('x'))
  expect(map.cards.get('x:ex1')?.ghost).toBe(false)
  expect(map.cards.get('x')?.ghost).toBe(false)
})

test('the id takes the first free number, and a removed excerpt keeps its number', () => {
  const state = fold(add('x'), quoted())
  const plan = planQuote(state, { card: '#x', text: 'pick a grid', ...pointer, speaker: 'person' })
  expect(plan.events[0]).toMatchObject({ type: 'map:excerpt-quoted', id: 'x:ex2', cite: 'x' })
  expect(plan.lines.join('\n')).toContain('message 4, span 3 to 14')
  state.removed.set('x:ex2', state.cards.get('x') as never)
  expect(planQuote(state, { card: 'x', text: 'pick a grid', ...pointer, speaker: 'person' }).events[0]).toMatchObject({ id: 'x:ex3' })
})

function planAccept(id: string) {
  return [accept(id), accept(`${id}:ex1`)]
}

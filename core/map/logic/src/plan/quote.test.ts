import { expect, test } from 'bun:test'
import { accept, add, asideOf, event, fold } from '../events/testkit.ts'
import { planAccept, planDiscard } from './carry.ts'
import { planQuote } from './quote.ts'

const pointer = { conversation: 'chat', session: 's1', message: 0, start: 0, end: 4, speaker: 'agent', time: 'T' } as const
const quote = (state: ReturnType<typeof fold>) => planQuote(state, { card: 'x', text: 'seat', ...pointer })

test('an accept of the citing card takes its excerpt, and a discard drops both', () => {
  const state = fold(add('x'))
  const events = quote(state).events.map((e) => event(e.type, e))
  const withExcerpt = fold(add('x'), ...events)
  expect(planAccept(withExcerpt, { id: 'x' }).events.map((e) => e.id)).toEqual(['x', 'x:ex1'])
  expect(planDiscard(withExcerpt, { id: 'x' }).events.map((e) => e.id)).toEqual(['x:ex1', 'x'])
})

test('no change of an excerpt is accepted, and a note on it works', () => {
  const events = quote(fold(add('x'))).events.map((e) => event(e.type, e))
  const body = (type: string, fields: Record<string, unknown>) => asideOf(add('x'), ...events, event(type, { id: 'x:ex1', ...fields }))[0] ?? ''
  expect(body('map:retitled', { title: 'other' })).toContain('is an excerpt')
  expect(body('map:edited', { body: 'other' })).toContain('is an excerpt')
  expect(body('map:edited', { who: 'you' })).toContain('is an excerpt')
  expect(asideOf(add('x'), ...events, accept('x'), accept('x:ex1'), event('map:retitled', { id: 'x:ex1', title: 'o' }))[0]).toContain('is an excerpt')
  expect(asideOf(add('x'), ...events, event('map:noted', { id: 'x:ex1', text: 'seen' }))).toEqual([])
  expect(asideOf(add('x'), ...events, event('map:linked', { from: 'x', to: 'x:ex1', link: 'supported_by', why: '' }))[0]).toContain(
    'card to a source',
  )
})

test('a plain add of an excerpt is refused', () => {
  expect(asideOf(add('e', { kind: 'excerpt', parent: null }))[0]).toContain('only by werk quote')
})

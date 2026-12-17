import { expect, test } from 'bun:test'
import type { LogEvent } from './events.ts'
import { applyChecked, foldEvents, UNREADABLE_TYPE } from './fold.ts'
import { createFoldRegistry } from './fold-registry.ts'
import { Refusal } from './refusal.ts'
import { emptyMap } from './state.ts'

const event = (type: string, extra: Record<string, unknown> = {}): LogEvent => ({ type, at: '2026-01-01T00:00:00Z', actor: 'test', ...extra })

test('the fold applies each event in log order', () => {
  const registry = createFoldRegistry()
  registry.register('x:push', (state, e) => {
    state.order.push(String(e.id))
  })
  const state = foldEvents([event('x:push', { id: 'a' }), event('x:push', { id: 'b' })], registry)
  expect(state.order).toEqual(['a', 'b'])
  expect(state.passedOver).toBe(0)
})

test('a line with no rule is counted and passed over', () => {
  const state = foldEvents([event('unknown:thing'), event('unknown:other')], createFoldRegistry())
  expect(state.passedOver).toBe(2)
  expect(state.cards.size).toBe(0)
})

test('each fold starts from an empty map', () => {
  const registry = createFoldRegistry()
  registry.register('x:push', (state) => {
    state.order.push('n')
  })
  const log = [event('x:push')]
  expect(foldEvents(log, registry).order).toEqual(['n'])
  expect(foldEvents(log, registry).order).toEqual(['n'])
})

test('a line that breaks a rule is set aside with its line number, and the lines after it still fold', () => {
  const registry = createFoldRegistry()
  registry.register(
    'x:push',
    (state, e) => {
      state.order.push(String(e.id))
    },
    (_state, e) => (e.id === 'bad' ? 'a bad id is refused' : undefined),
  )
  const state = foldEvents([event('x:push', { id: 'a' }), event('x:push', { id: 'bad' }), event('x:push', { id: 'c' })], registry)
  expect(state.order).toEqual(['a', 'c'])
  expect(state.setAside).toEqual([{ line: 2, rule: 'a bad id is refused' }])
})

test('an unreadable line is set aside with the reason the store gave, and counts as a line', () => {
  const state = foldEvents(
    [{ type: UNREADABLE_TYPE, error: 'the line is not valid JSON' } as never, { type: UNREADABLE_TYPE } as never],
    createFoldRegistry(),
  )
  expect(state.setAside).toEqual([
    { line: 1, rule: 'the line is not valid JSON' },
    { line: 2, rule: 'the line is not an event' },
  ])
})

test('a rule or a check that throws on a malformed event sets the line aside', () => {
  const registry = createFoldRegistry()
  registry.register('x:throws', () => {
    throw new Error('no id')
  })
  registry.register(
    'x:checks',
    () => {},
    () => {
      throw new Error('no title')
    },
  )
  const state = foldEvents([event('x:throws'), event('x:checks')], registry)
  expect(state.setAside).toEqual([
    { line: 1, rule: 'the event is malformed: no id' },
    { line: 2, rule: 'the event is malformed: no title' },
  ])
})

test('a write applies each event after the one before it, and the first broken rule refuses the whole write', () => {
  const registry = createFoldRegistry()
  registry.register(
    'x:push',
    (state, e) => {
      state.order.push(String(e.id))
    },
    (state, e) => (state.order.includes(String(e.id)) ? 'an id is pushed once' : undefined),
  )
  const state = emptyMap()
  applyChecked(state, [event('x:push', { id: 'a' }), event('x:push', { id: 'b' })], registry)
  expect(state.order).toEqual(['a', 'b'])
  expect(() => applyChecked(state, [event('x:push', { id: 'c' }), event('x:push', { id: 'c' })], registry)).toThrow(Refusal)
  expect(() => applyChecked(state, [event('x:unknown')], registry)).toThrow('no rule folds the event type x:unknown')
})

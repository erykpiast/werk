import { expect, test } from 'bun:test'
import type { LogEvent } from './events.ts'
import { foldEvents } from './fold.ts'
import { createFoldRegistry } from './fold-registry.ts'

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

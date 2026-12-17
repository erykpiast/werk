import { expect, test } from 'bun:test'
import { createFoldRegistry } from './fold-registry.ts'

test('a registered rule is found by its event type', () => {
  const registry = createFoldRegistry()
  const rule = () => {}
  registry.register('x:one', rule)
  expect(registry.rule('x:one')).toBe(rule)
  expect(registry.rule('x:two')).toBeUndefined()
  expect(registry.types()).toEqual(['x:one'])
})

test('a second rule for one event type is refused', () => {
  const registry = createFoldRegistry()
  registry.register('x:one', () => {})
  expect(() => registry.register('x:one', () => {})).toThrow('x:one')
})

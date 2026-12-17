import { expect, test } from 'bun:test'
import { createFoldRegistry } from './fold-registry.ts'

test('a registry holds the rule and the check of each type, and lists the types in order', () => {
  const registry = createFoldRegistry()
  const rule = () => {}
  const check = () => 'no'
  registry.register('x:a', rule, check)
  registry.register('x:b', rule)
  expect(registry.rule('x:a')).toBe(rule)
  expect(registry.check('x:a')).toBe(check)
  expect(registry.check('x:b')).toBeUndefined()
  expect(registry.rule('x:none')).toBeUndefined()
  expect(registry.types()).toEqual(['x:a', 'x:b'])
})

test('a second rule for one type is refused', () => {
  const registry = createFoldRegistry()
  registry.register('x:a', () => {})
  expect(() => registry.register('x:a', () => {})).toThrow('already registered')
})

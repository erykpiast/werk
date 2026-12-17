import { expect, test } from 'bun:test'
import { createViewRegistry, viewPath } from './views.ts'

test('a registry holds the views that were added, in order, and names none of its own', () => {
  const registry = createViewRegistry()
  expect(registry.views()).toEqual([])
  registry.register({ id: 'map', label: 'Map' })
  registry.register({ id: 'board', label: 'Board' })
  expect(registry.views().map((view) => view.id)).toEqual(['map', 'board'])
})

test('a view added twice is refused', () => {
  const registry = createViewRegistry()
  registry.register({ id: 'map', label: 'Map' })
  expect(() => registry.register({ id: 'map', label: 'Again' })).toThrow('registered twice')
})

test('the address of a view starts with its id', () => {
  expect(viewPath('map')).toBe('/map')
  expect(viewPath({ id: 'board', label: 'Board' })).toBe('/board')
})

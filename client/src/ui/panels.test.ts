import { expect, test } from 'bun:test'
import { createPanelRegistry } from './panels.ts'

const panel = (id: string, slot: 'action' | 'section', order: number) => ({ id, slot, order, render: () => null })

test('the panels of a slot come in order, and a slot holds only its own panels', () => {
  const registry = createPanelRegistry()
  registry.register(panel('b', 'section', 20))
  registry.register(panel('a', 'section', 10))
  registry.register(panel('x', 'action', 5))
  expect(registry.panels('section').map((each) => each.id)).toEqual(['a', 'b'])
  expect(registry.panels('action').map((each) => each.id)).toEqual(['x'])
})

test('a second panel with the same name is refused', () => {
  const registry = createPanelRegistry()
  registry.register(panel('a', 'section', 1))
  expect(() => registry.register(panel('a', 'action', 2))).toThrow('already registered')
})

import { expect, test } from 'bun:test'
import { accept, add, asideOf, event, fold } from './testkit.ts'

const retitle = (id: string, title: string) => event('map:retitled', { id, title })

test('a retitle changes the title of an open card', () => {
  expect(fold(add('x'), accept('x'), retitle('x', 'New')).cards.get('x')?.title).toBe('New')
})

test('a retitle of a ghost, of a decided card or of a node the map lacks is refused', () => {
  expect(asideOf(add('x'), retitle('x', 'New'))[0]).toContain('its words are frozen')
  expect(asideOf(retitle('what', 'New'))[0]).toContain('is decided and frozen')
  expect(asideOf(retitle('nope', 'New'))).toEqual(['3: no node #nope in the map'])
})

test('a retitle needs a title', () => {
  expect(asideOf(add('x'), accept('x'), retitle('x', ' '))).toEqual(['5: a card needs a title'])
})

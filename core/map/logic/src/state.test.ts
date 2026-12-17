import { expect, test } from 'bun:test'
import { emptyMap, isRoot, newNode, oneOf, WHO } from './state.ts'

test('an empty map holds no node, no link and no line set aside', () => {
  const map = emptyMap()
  expect(map.cards.size).toBe(0)
  expect(map.links).toEqual([])
  expect(map.order).toEqual([])
  expect(map.passedOver).toBe(0)
  expect(map.setAside).toEqual([])
})

test('two empty maps share nothing', () => {
  const a = emptyMap()
  a.order.push('x')
  a.links.push({ from: 'a', to: 'b', type: 'depends_on', why: 'r' })
  expect(emptyMap().order).toEqual([])
  expect(emptyMap().links).toEqual([])
})

test('a new node is a real open card with every word empty, and the given fields replace the defaults', () => {
  expect(newNode('x')).toMatchObject({ id: 'x', kind: 'card', status: 'open', ghost: false, who: null, parent: null, title: '' })
  expect(newNode('x', { ghost: true, title: 'T' })).toMatchObject({ ghost: true, title: 'T' })
})

test('oneOf accepts a listed text and nothing else', () => {
  expect(oneOf(WHO, 'you')).toBe(true)
  expect(oneOf(WHO, 'them')).toBe(false)
  expect(oneOf(WHO, undefined)).toBe(false)
})

test('the two top cards are the roots', () => {
  expect(isRoot('what')).toBe(true)
  expect(isRoot('how')).toBe(true)
  expect(isRoot('x')).toBe(false)
})

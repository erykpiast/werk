import { expect, test } from 'bun:test'
import { emptyMap } from './state.ts'

test('an empty map holds no card and passed over nothing', () => {
  const map = emptyMap()
  expect(map.cards.size).toBe(0)
  expect(map.order).toEqual([])
  expect(map.passedOver).toBe(0)
})

test('two empty maps share nothing', () => {
  const a = emptyMap()
  a.order.push('x')
  expect(emptyMap().order).toEqual([])
})

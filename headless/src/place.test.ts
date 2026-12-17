import { expect, test } from 'bun:test'
import { type PlaceStore, placeKey, rememberPlace, tabTarget } from './place.ts'

const memory = (): PlaceStore & { data: Map<string, string> } => {
  const data = new Map<string, string>()
  return { data, get: (key) => data.get(key) ?? null, set: (key, value) => void data.set(key, value) }
}
const map = { id: 'map', label: 'Map' }
const views = [map]
const known = new Set(['what', 'how', 'a:opt0'])

test('a card that opened is kept as the last place of its view', () => {
  const store = memory()
  rememberPlace(store, 'map', 'a:opt0', known)
  expect(store.data.get(placeKey('map'))).toBe('/map/a%3Aopt0')
})

test('a card that the map does not hold is never kept', () => {
  const store = memory()
  rememberPlace(store, 'map', 'gone', known)
  expect(store.data.size).toBe(0)
})

test('the tab of a view opens its last card, and the home when nothing is kept', () => {
  const store = memory()
  expect(tabTarget(store, map, views, known)).toBe('/map')
  rememberPlace(store, 'map', 'how', known)
  expect(tabTarget(store, map, views, known)).toBe('/map/how')
})

test('a kept card that the map no longer holds, or a kept text that is not a card address, opens the home', () => {
  const store = memory()
  store.data.set(placeKey('map'), '/map/removed')
  expect(tabTarget(store, map, views, known)).toBe('/map')
  store.data.set(placeKey('map'), '/map')
  expect(tabTarget(store, map, views, known)).toBe('/map')
  store.data.set(placeKey('map'), '/board/what')
  expect(tabTarget(store, map, views, known)).toBe('/map')
  store.data.set(placeKey('map'), 'junk')
  expect(tabTarget(store, map, views, known)).toBe('/map')
})

import { expect, test } from 'bun:test'
import { addressOf, parseAddress } from './route.ts'

const views = [{ id: 'map', label: 'Map' }]

test('the bare address, the home and a card each have a route', () => {
  expect(parseAddress('/', views)).toEqual({ kind: 'bare' })
  expect(parseAddress('/map', views)).toEqual({ kind: 'home', view: 'map' })
  expect(parseAddress('/map/what', views)).toEqual({ kind: 'card', view: 'map', id: 'what' })
})

test('a card id is URL-encoded, so an option id makes a valid address', () => {
  expect(parseAddress('/map/how-x%3Aopt0', views)).toEqual({ kind: 'card', view: 'map', id: 'how-x:opt0' })
  expect(addressOf('map', 'how-x:opt0')).toBe('/map/how-x%3Aopt0')
  expect(addressOf('map')).toBe('/map')
})

test('an address of a view that is not built is not found', () => {
  expect(parseAddress('/board', views)).toEqual({ kind: 'not-found' })
  expect(parseAddress('/board/x', views)).toEqual({ kind: 'not-found' })
  expect(parseAddress('/elsewhere', views)).toEqual({ kind: 'not-found' })
  expect(parseAddress('/mapx', views)).toEqual({ kind: 'not-found' })
})

test('the map with an extra part that is not a card address form is not found', () => {
  for (const path of ['/map/', '/map/a/b', '/map/%E0%A4%A', '/map/-bad', '/map/a%20b', '/map//']) {
    expect(parseAddress(path, views), path).toEqual({ kind: 'not-found' })
  }
})

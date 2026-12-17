import { expect, test } from 'bun:test'
import { addressOf, parseAddress, ticketAddress, underView } from './route.ts'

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

const board = [...views, { id: 'board', label: 'Board', addresses: 'tickets' as const, island: true }]

test('the board has a home and a ticket, written as the subtree and the number after the view', () => {
  expect(parseAddress('/board', board)).toEqual({ kind: 'home', view: 'board' })
  expect(parseAddress('/board/v0/43', board)).toEqual({ kind: 'ticket', view: 'board', subtree: 'v0', id: 'v0/43' })
  expect(parseAddress('/board/v0/1', board)).toEqual({ kind: 'ticket', view: 'board', subtree: 'v0', id: 'v0/01' })
  expect(parseAddress('/board/a%3Ab/02', board)).toEqual({ kind: 'ticket', view: 'board', subtree: 'a:b', id: 'a:b/02' })
  expect(ticketAddress('board', 'a:b/02')).toBe('/board/a%3Ab/02')
})

test('a board address that is not a subtree and a number is not found, and a map address keeps its card form', () => {
  for (const path of ['/board/v0', '/board/v0/x', '/board/v0/1/2', '/board/-bad/01', '/board/%E0%A4%A/01']) {
    expect(parseAddress(path, board), path).toEqual({ kind: 'not-found' })
  }
  expect(parseAddress('/map/what', board)).toEqual({ kind: 'card', view: 'map', id: 'what' })
})

test('a path under a built view is told from one outside every view', () => {
  expect(underView('/board/v0/43', board)?.id).toBe('board')
  expect(underView('/elsewhere/x', board)).toBeUndefined()
  expect(underView('/board', board)).toBeUndefined()
})

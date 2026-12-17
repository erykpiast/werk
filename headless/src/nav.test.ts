import { expect, test } from 'bun:test'
import { cardLinkTarget, createNewestOnly, isPlainClick } from './nav.ts'

const views = [{ id: 'map', label: 'Map' }]
const click = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false }
const ORIGIN = 'http://127.0.0.1:41300'

test('only the main button with no modifier is a plain click', () => {
  expect(isPlainClick(click)).toBe(true)
  for (const change of [{ button: 1 }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { defaultPrevented: true }]) {
    expect(isPlainClick({ ...click, ...change })).toBe(false)
  }
})

test('a link to a card of a built view opens in the page, with its id decoded', () => {
  expect(cardLinkTarget({ href: '/map/a-b' }, ORIGIN, views)).toEqual({ view: 'map', id: 'a-b' })
  expect(cardLinkTarget({ href: `${ORIGIN}/map/opt%3A0`, target: '_self' }, ORIGIN, views)).toEqual({ view: 'map', id: 'opt:0' })
})

test('every other link is left to the browser', () => {
  expect(cardLinkTarget({ href: '/map' }, ORIGIN, views)).toBeUndefined()
  expect(cardLinkTarget({ href: '/board/a' }, ORIGIN, views)).toBeUndefined()
  expect(cardLinkTarget({ href: 'https://example.com/map/a' }, ORIGIN, views)).toBeUndefined()
  expect(cardLinkTarget({ href: '/map/a', target: '_blank' }, ORIGIN, views)).toBeUndefined()
  expect(cardLinkTarget({ href: '/map/a', download: true }, ORIGIN, views)).toBeUndefined()
  expect(cardLinkTarget({ href: 'http://[bad' }, ORIGIN, views)).toBeUndefined()
})

test('only the newest read may land', () => {
  const reads = createNewestOnly()
  const first = reads.begin()
  expect(first()).toBe(true)
  const second = reads.begin()
  expect(first()).toBe(false)
  expect(second()).toBe(true)
})

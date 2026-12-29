/** The pure rules of the drawers: the address, what is large, and what a close leaves. See #ui-board. */
import { describe, expect, test } from 'bun:test'
import {
  closed,
  closeLevel,
  headHTML,
  innermost,
  isBig,
  openAt,
  readAddress,
  SHORT_PAGE,
  splitHTML,
  teaserHTML,
  writeAddress,
} from '../web/drawer.js'

const open = { ...closed(), run: 'v0', at: 'plan.bodies', item: 's4', sess: '9', tab: 'pipeline', big: { 1: true, 2: false, 3: true } }

describe('the address', () => {
  test('it holds the whole view, so a reload shows the same drawers', () => {
    expect(readAddress(writeAddress(open))).toEqual(open)
  })

  test('a closed view has no query', () => {
    expect(writeAddress(closed())).toBe('')
    expect(readAddress('')).toEqual(closed())
  })

  test('a row with no stage, and a tab that does not exist, are dropped', () => {
    expect(readAddress('?item=s1&tab=nope')).toEqual(closed())
  })
})

describe('the size of a drawer', () => {
  test('the bottom drawer opens large on a short page, until a person says otherwise', () => {
    expect(isBig(closed(), 1, SHORT_PAGE - 1)).toBe(true)
    expect(isBig(closed(), 1, SHORT_PAGE)).toBe(false)
    expect(isBig(closed(), 2, 600)).toBe(false)
    expect(isBig({ ...closed(), big: { 1: false } }, 1, 600)).toBe(false)
  })
})

describe('close', () => {
  test('Escape closes the innermost drawer', () => {
    expect(innermost(open, null)).toBe(3)
    expect(innermost({ ...open, sess: null }, null)).toBe(2)
    expect(innermost({ ...open, sess: null, item: null }, { id: 'v0/01' })).toBe(2)
    expect(innermost({ ...open, sess: null, item: null }, null)).toBe(1)
    expect(innermost(closed(), null)).toBe(0)
  })

  test('a close keeps the drawers outside it, and drops the size of those inside', () => {
    expect(closeLevel(open, 3)).toMatchObject({ sess: null, item: 's4', big: { 1: true, 2: false } })
    expect(closeLevel(open, 2)).toMatchObject({ item: null, sess: null, tab: null, at: 'plan.bodies', big: { 1: true } })
    expect(closeLevel(open, 1)).toEqual({ ...closed(), run: 'v0' })
  })

  test('another stage keeps a large bottom drawer large, and closes what was inside', () => {
    expect(openAt(open, 'build')).toMatchObject({ at: 'build', item: null, sess: null, big: { 1: true } })
    expect(openAt(closed(), 'val.run', 'h01.1')).toMatchObject({ item: 'h01.1', big: {} })
  })
})

describe('the frame', () => {
  test('the head holds the size and close buttons of its level', () => {
    const html = headHTML({ id: 'a <b>', title: 't', level: 2, big: false, live: true })
    expect(html).toContain('data-big="2"')
    expect(html).toContain('data-close="2"')
    expect(html).toContain('a &lt;b&gt;')
    expect(html).toContain('pulse')
    expect(headHTML({ id: 'a', title: 't', level: 1, big: true })).toContain('Make this drawer smaller')
  })

  test('a large drawer leaves only a teaser of what was beside it, and the teaser closes it', () => {
    expect(splitHTML('L', '', { teaser: 'list', level: 2, big: true })).toBe('<div class="split"><div class="dr-left">L</div></div>')
    const small = splitHTML('L', 'R', { teaser: 'list', level: 2, big: false })
    expect(small).not.toContain('teaser')
    expect(small).toContain('<div class="dr-left">L</div>')
    const big = splitHTML('L', 'R', { teaser: 'list', level: 2, big: true })
    expect(big).toContain('class="teaser vert" data-close="2"')
    expect(big).toContain('<div class="dr-left" hidden>L</div>')
    expect(teaserHTML({ level: 1, label: 'run map', title: 'Show the map', parts: '<em>p</em>' })).toContain('data-close="1"')
  })
})

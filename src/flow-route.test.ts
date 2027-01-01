// #ui-flow-tabs-address: the address of the Flow view names the tab, the scope and the filters.
import { describe, expect, test } from 'bun:test'
import { CARD_FILTERS, flowPath, readFlow, readParams, sortStart, TABS } from '../web/flow-route.js'

/** The two parts of an address that readFlow takes. */
const read = (path: string) => {
  const url = new URL(path, 'http://x')
  return readFlow(decodeURIComponent(url.pathname.split('/')[2] ?? ''), url.search)
}

describe('the address of the Flow view', () => {
  test('a bare address is Home of the whole map, and one card after it is the scope', () => {
    expect(read('/flow')).toEqual({ tab: 'home', scope: 'what', params: {} })
    expect(read('/flow/upstream')).toEqual({ tab: 'home', scope: 'upstream', params: {} })
    expect(flowPath()).toBe('/flow')
    expect(flowPath({ tab: 'home', scope: 'a:opt0' })).toBe('/flow/a%3Aopt0')
  })

  test('a tab is a part of the path, and its scope stands in the query', () => {
    expect(read('/flow/subtrees?scope=upstream&depth=all')).toEqual({ tab: 'subtrees', scope: 'upstream', params: { depth: 'all' } })
    expect(flowPath({ tab: 'subtrees', scope: 'upstream', params: { depth: 'all' } })).toBe('/flow/subtrees?scope=upstream&depth=all')
  })

  test('a card with the id of a tab still has an address on Home', () => {
    for (const scope of TABS) {
      const path = flowPath({ tab: 'home', scope })
      expect(path).toBe(`/flow?scope=${scope}`)
      expect(read(path)).toMatchObject({ tab: 'home', scope })
    }
  })

  test('a filter with its default stays out, and every other one comes back', () => {
    expect(flowPath({ tab: 'cards', params: readParams('cards') })).toBe('/flow/cards')
    expect(flowPath({ tab: 'agents', params: readParams('agents') })).toBe('/flow/agents')
    const cards = { filter: 'stale', q: 'a b&c', sort: 'id', dir: 'desc' }
    expect(read(flowPath({ tab: 'cards', params: cards })).params).toEqual(cards)
    const agents = { state: 'running', q: 'layout', all: true, log: 'assistant/toolu_1' }
    expect(read(flowPath({ tab: 'agents', params: agents })).params).toEqual(agents)
  })

  test('the natural order of a column stays out of the address', () => {
    expect([sortStart('id'), sortStart('status'), sortStart('last')]).toEqual(['asc', 'asc', 'desc'])
    expect(flowPath({ tab: 'cards', params: { ...readParams('cards'), sort: 'id', dir: 'asc' } })).toBe('/flow/cards?sort=id')
    expect(flowPath({ tab: 'cards', params: { ...readParams('cards'), dir: 'asc' } })).toBe('/flow/cards?dir=asc')
  })

  test('an unknown value reads as the default', () => {
    expect(readParams('cards', '?filter=none&sort=x&dir=x')).toEqual(readParams('cards'))
    expect(readParams('subtrees', '?depth=x')).toEqual({ depth: 'top' })
    expect(readParams('agents', '?state=x&all=yes')).toEqual(readParams('agents'))
    expect(CARD_FILTERS.every((f) => readParams('cards', `?filter=${f}`).filter === f)).toBe(true)
  })
})

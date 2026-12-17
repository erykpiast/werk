import { expect, test } from 'bun:test'
import type { CardView, IndexNode } from '@werk/map'
import { renderPage } from './page.tsx'

const views = [{ id: 'map', label: 'Map' }]
const node = (id: string, title: string, fields: Partial<IndexNode> = {}): IndexNode => ({
  id,
  kind: 'card',
  title,
  reason: '',
  status: 'decided',
  stale: false,
  postponed: false,
  parent: null,
  ...fields,
})
const nodes = [
  node('what', 'Requirements', { reason: 'See #how.' }),
  node('how', 'Build rules'),
  node('a', 'Child A', { parent: 'what' }),
  node('b', 'Child B', { parent: 'a', status: 'proto' }),
]

test('the home answers with both top cards, the tabs and the drag handle', () => {
  const page = renderPage('/map', nodes, views)
  expect(page.status).toBe(200)
  expect(page.title).toBe('Map · werk')
  expect(page.app).toContain('data-card="what"')
  expect(page.app).toContain('data-card="how"')
  expect(page.app).toContain('href="/map/how"')
  expect(page.app).toContain('data-island="view-tabs"')
  expect(page.app).toContain('data-island="pane-handle"')
  expect(page.app).toContain('data-island="search-box"')
  expect(page.app).toContain('role="combobox"')
  expect(page.app).toContain('role="tab"')
  expect(page.app).toContain('role="separator"')
  expect(page.app).not.toContain('data-open-card')
})

test('a tab comes from each built view, and only the view in use is selected', () => {
  const two = [...views, { id: 'board', label: 'Board' }]
  const page = renderPage('/map', nodes, two)
  expect(page.app.match(/role="tab"/g)).toHaveLength(2)
  expect(page.app).toContain('aria-selected="true"')
  expect(page.app.match(/aria-selected="true"/g)).toHaveLength(1)
})

const view = (id: string, title: string, trail: { id: string; title: string }[]): CardView => ({
  hero: {
    id,
    kind: 'card',
    title,
    reason: '',
    status: 'proto',
    ghost: false,
    pending: null,
    stale: false,
    postponed: false,
    paused: false,
    who: null,
    unchallenged: false,
    below: 0,
    evidence: 0,
    body: '',
    proposed: false,
    change: null,
    remove: null,
    depth: trail.length - 1,
    rollup: { cards: 1, open: 1, proto: 0, decided: 0, postponedCards: 0, postponed: 0, stale: 0, unchallenged: 0 },
  },
  trail,
  subcards: [],
  options: [],
  ids: [id],
  sections: { kills: [], links: [], targets: [], stale: [], paused: [], notes: [] },
})
const trailB = [
  { id: 'what', title: 'Requirements' },
  { id: 'a', title: 'Child A' },
  { id: 'b', title: 'Child B' },
]

test('a card answers with its page and the path from Home, and says which card is open', () => {
  const page = renderPage('/map/b', nodes, views, view('b', 'Child B', trailB))
  expect(page.status).toBe(200)
  expect(page.title).toBe('Child B · werk')
  expect(page.app).toContain('data-open-card="b"')
  expect(page.app).toContain('data-page="card"')
  const trail = page.app.slice(page.app.indexOf('Breadcrumbs'), page.app.indexOf('data-crumbs="overlay"'))
  expect(trail.indexOf('>Home<')).toBeLessThan(trail.indexOf('>Requirements<'))
  expect(trail.indexOf('>Requirements<')).toBeLessThan(trail.indexOf('>Child A<'))
  expect(trail.indexOf('>Child A<')).toBeLessThan(trail.indexOf('>Child B<'))
  expect(trail).toContain('href="/map/a"')
  expect(trail.match(/<a /g)).toHaveLength(3)
})

test('the crumbs and the view come apart, for a page that moves inside itself', () => {
  const page = renderPage('/map/b', nodes, views, view('b', 'Child B', trailB))
  expect(page.crumbs).toContain('Breadcrumbs')
  expect(page.crumbs).not.toContain('data-page')
  expect(page.body).toContain('data-page="card"')
  expect(page.body).not.toContain('Breadcrumbs')
  expect(renderPage('/map', nodes, views).body).toContain('data-page="home"')
})

test('a card that the map does not hold answers 404 with a page of its own inside the frame, header and search box kept', () => {
  const page = renderPage('/map/nothing', nodes, views)
  expect(page.status).toBe(404)
  expect(page.title).toBe('No card #nothing · werk')
  expect(page.app).toContain('data-island="search-box"')
  expect(page.app).toContain('data-island="view-tabs"')
  expect(page.app).toContain('No card #nothing')
  expect(page.app).toContain('data-page="card-missing"')
  expect(page.body).toContain('data-missing="unknown"')
  // A card that the map does not hold is never the last place of the view.
  expect(page.app).not.toContain('data-open-card')
  expect(page.crumbs).toContain('Breadcrumbs')
})

test('an unknown id lists the three cards with the nearest ids as links, never a proposed one', () => {
  const near = [
    ...nodes,
    node('bb', 'Child BB', { parent: 'a' }),
    node('bbb', 'Child BBB', { parent: 'a' }),
    node('zzzzzzzz', 'Far away', { parent: 'what' }),
  ]
  const page = renderPage('/map/bx', near, views)
  expect(page.body.match(/data-nearest=/g)).toHaveLength(3)
  expect(page.body).toContain('href="/map/b"')
  expect(page.body).toContain('href="/map/bb"')
  expect(page.body).not.toContain('href="/map/zzzzzzzz"')
})

test('a removed card answers 404 with its struck-through last title and the removal date, and the crumbs end at its title', () => {
  const gone = { kind: 'removed' as const, id: 'old', title: 'Old card', at: '2026-11-03T10:00:00Z' }
  const page = renderPage('/map/old', nodes, views, undefined, gone)
  expect(page.status).toBe(404)
  expect(page.title).toBe('Old card · werk')
  expect(page.body).toContain('line-through')
  expect(page.body).toContain('Removed from the map')
  expect(page.body).toContain('3 Nov 2026')
  expect(page.crumbs).toContain('Old card')
  expect(page.app).toContain('data-island="search-box"')
})

test('an address that no built view owns and a view that is not built are not found', () => {
  for (const path of ['/board', '/map/a/b', '/map/', '/other']) {
    const page = renderPage(path, nodes, views)
    expect(page.status, path).toBe(404)
    expect(page.app, path).toContain('Not found')
  }
})

test('the bare address is a page that links to the map', () => {
  const page = renderPage('/', [], views)
  expect(page.status).toBe(200)
  expect(page.app).toContain('href="/map"')
})

test('header row 2 shows the counts of the open card on the left, and the home shows none', () => {
  const counted = nodes.map((node) =>
    node.id === 'what'
      ? { ...node, rollup: { cards: 4, open: 1, proto: 0, decided: 3, postponedCards: 0, postponed: 0, stale: 0, unchallenged: 0 } }
      : node,
  )
  const page = renderPage('/map/what', counted, views, view('what', 'Requirements', [{ id: 'what', title: 'Requirements' }]))
  expect(page.counts).toContain('data-count="cards"')
  expect(page.counts).toContain('data-count="decided"')
  expect(page.app.indexOf('data-live="counts"')).toBeLessThan(page.app.indexOf('role="tablist"'))
  expect(renderPage('/map', counted, views).counts).toBe('')
})

test('the right pane holds the chat island, with the open card as its prop and none on the home', () => {
  const card = renderPage('/map/b', nodes, views, view('b', 'Child B', trailB)).app
  expect(card).toContain('data-island="chat-pane"')
  expect(card).toContain('data-props="{&quot;card&quot;:&quot;b&quot;}"')
  expect(card).toContain('data-slot="chat-log"')
  expect(card).toContain('data-state="loading"')
  const home = renderPage('/map', nodes, views).app
  expect(home).toContain('data-island="chat-pane"')
  expect(home).not.toContain('&quot;card&quot;')
})

test('an address with an extra path part is not found and keeps the header and its search box', () => {
  const page = renderPage('/map/a/extra', nodes, views)
  expect(page.status).toBe(404)
  expect(page.app).toContain('This address is not a page of werk.')
  expect(page.app).toContain('data-island="search-box"')
  expect(page.app).not.toContain('data-card="a"')
  expect(renderPage('/nowhere/a', nodes, views).app).not.toContain('data-island="search-box"')
})

import { expect, test } from 'bun:test'
import type { IndexNode } from '@werk/map'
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

test('a card answers with its page and the path from Home, and says which card is open', () => {
  const page = renderPage('/map/b', nodes, views)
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

test('a loop in the parents of a card ends the path', () => {
  const looped = [node('x', 'X', { parent: 'y' }), node('y', 'Y', { parent: 'x' })]
  expect(renderPage('/map/x', looped, views).status).toBe(200)
})

test('an address that no built view owns, a missing card and a view that is not built are not found', () => {
  for (const path of ['/board', '/map/nothing', '/map/a/b', '/map/', '/other']) {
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

test('the right pane holds the chat island, with the open card as its prop and none on the home', () => {
  const card = renderPage('/map/b', nodes, views).app
  expect(card).toContain('data-island="chat-pane"')
  expect(card).toContain('data-props="{&quot;card&quot;:&quot;b&quot;}"')
  expect(card).toContain('data-slot="chat-log"')
  expect(card).toContain('data-state="loading"')
  const home = renderPage('/map', nodes, views).app
  expect(home).toContain('data-island="chat-pane"')
  expect(home).not.toContain('&quot;card&quot;')
})

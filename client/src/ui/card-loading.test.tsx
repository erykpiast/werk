import { expect, test } from 'bun:test'
import type { IndexNode } from '@werk/map'
import { renderToStaticMarkup } from 'react-dom/server'
import { CardLoading, depthOf, loadingTrail } from './card-loading.tsx'

const node = (id: string, title: string, parent: string | null, fields: Partial<IndexNode> = {}): IndexNode => ({
  id,
  kind: 'card',
  title,
  reason: '',
  status: 'proto',
  stale: false,
  postponed: false,
  parent,
  ...fields,
})
const nodes = [node('what', 'Requirements', null), node('a', 'Child A', 'what'), node('b', 'Child `B`', 'a')]

test('the loading page shows the id and the title from the index at once, and blocks in place of the text', () => {
  const html = renderToStaticMarkup(<CardLoading id="b" nodes={nodes} />)
  expect(html).toContain('data-state="loading"')
  expect(html).toContain('aria-busy="true"')
  expect(html).toContain('>b</span>')
  expect(html).toContain('Child <code>B</code>')
  expect(html).toContain('data-tag="status"')
  for (const place of ['why', 'body', 'neighbours']) expect(html).toContain(`data-skeleton="${place}"`)
  expect(html).toContain('data-slot="skeleton"')
  expect(html).not.toContain('data-hero')
})

test('the title has the heading size that the loaded title will have, so the row does not move', () => {
  expect(renderToStaticMarkup(<CardLoading id="what" nodes={nodes} />)).toContain('<h1')
  expect(renderToStaticMarkup(<CardLoading id="a" nodes={nodes} />)).toContain('<h2')
  expect(renderToStaticMarkup(<CardLoading id="b" nodes={nodes} />)).toContain('<h3')
  expect([depthOf(nodes, 'what'), depthOf(nodes, 'a'), depthOf(nodes, 'b'), depthOf(nodes, 'nope')]).toEqual([0, 1, 2, 0])
})

test('a card that the index lacks shows its id as the title, with no kind and status tags', () => {
  const html = renderToStaticMarkup(<CardLoading id="nope" nodes={nodes} />)
  expect(html).toContain('>nope</h1>')
  expect(html).not.toContain('data-tag="kind"')
  expect(html).toContain('data-slot="skeleton"')
})

test('the crumbs of a loading card run from Home through each ancestor to the card', () => {
  expect(loadingTrail(nodes, 'b', 'map')).toEqual([
    { label: 'Home', href: '/map' },
    { label: 'Requirements', href: '/map/what' },
    { label: 'Child A', href: '/map/a' },
    { label: 'Child `B`' },
  ])
  expect(loadingTrail(nodes, 'nope', 'map')).toEqual([{ label: 'Home', href: '/map' }, { label: 'nope' }])
})

test('a loop in the parents of the index ends the path instead of hanging', () => {
  const loop = [node('x', 'X', 'y'), node('y', 'Y', 'x')]
  expect(loadingTrail(loop, 'x', 'map').length).toBeLessThanOrEqual(3)
})

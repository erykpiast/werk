import { expect, test } from 'bun:test'
import { loadingHtml } from './loading.tsx'

test('the loading html is the crumbs and the view, both drawn from the index', () => {
  const nodes = [
    { id: 'a', kind: 'card' as const, title: 'Card A', reason: '', status: 'open' as const, stale: false, postponed: false, parent: null },
  ]
  const html = loadingHtml(nodes, 'a', 'map')
  expect(html.crumbs).toContain('Breadcrumbs')
  expect(html.crumbs).toContain('Card A')
  expect(html.body).toContain('data-state="loading"')
  expect(html.body).toContain('Card A')
})

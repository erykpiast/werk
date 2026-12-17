import { expect, test } from 'bun:test'
import type { IndexNode } from '@werk/map'
import { renderToStaticMarkup } from 'react-dom/server'
import { CardColumn } from './card-column.tsx'

const node = (fields: Partial<IndexNode> = {}): IndexNode => ({
  id: 'what',
  kind: 'card',
  title: 'What it does',
  reason: 'Because **reasons**.',
  status: 'decided',
  stale: false,
  postponed: false,
  parent: null,
  ...fields,
})

test('a column shows the status icon, the title as a link that is cut with its full text on hover, and the why as rendered text', () => {
  const html = renderToStaticMarkup(<CardColumn node={node()} ids={new Set(['what'])} view="map" />)
  expect(html).toContain('data-card="what"')
  expect(html).toContain('data-status="decided"')
  expect(html).toContain('title="What it does"')
  expect(html).toContain('href="/map/what"')
  expect(html).toContain('class="truncate"')
  expect(html).toContain('<strong>reasons</strong>')
})

test('a card with no reason shows no empty text box, and no card shows an empty box', () => {
  expect(renderToStaticMarkup(<CardColumn node={node({ reason: '' })} ids={new Set()} view="map" />)).not.toContain('markdown')
  const empty = renderToStaticMarkup(<CardColumn node={undefined} ids={new Set()} view="map" />)
  expect(empty).toContain('data-column="empty"')
  expect(empty).not.toContain('<h2')
})

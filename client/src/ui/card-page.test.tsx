import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { CardPage } from './card-page.tsx'

test('a card page shows the card at full width', () => {
  const node = { id: 'a', kind: 'card', title: 'A card', reason: 'Why.', status: 'proto', stale: false, postponed: false, parent: 'what' } as const
  const html = renderToStaticMarkup(<CardPage node={node} ids={new Set(['a'])} view="map" />)
  expect(html).toContain('data-page="card"')
  expect(html).toContain('A card')
  expect(html).toContain('data-status="proto"')
})

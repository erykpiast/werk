import { expect, test } from 'bun:test'
import type { IndexNode } from '@werk/map'
import { renderToStaticMarkup } from 'react-dom/server'
import { Home } from './home.tsx'

const card = (id: string, title: string): IndexNode => ({
  id,
  kind: 'card',
  title,
  reason: '',
  status: 'decided',
  stale: false,
  postponed: false,
  parent: null,
})

test('the home puts the requirements on the left and the build rules on the right, in two equal columns', () => {
  const html = renderToStaticMarkup(
    <Home what={card('what', 'Requirements')} how={card('how', 'Build rules')} ids={new Set(['what', 'how'])} view="map" />,
  )
  expect(html).toContain('grid-cols-2')
  expect(html.indexOf('Requirements')).toBeGreaterThan(-1)
  expect(html.indexOf('Requirements')).toBeLessThan(html.indexOf('Build rules'))
})

test('with no build-rules card the right column is an empty box', () => {
  const html = renderToStaticMarkup(<Home what={card('what', 'Requirements')} how={undefined} ids={new Set(['what'])} view="map" />)
  expect(html).toContain('data-column="empty"')
})

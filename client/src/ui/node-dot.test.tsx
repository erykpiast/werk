import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { NodeDot } from './node-dot.tsx'

const card = { kind: 'card', status: 'decided', stale: false, postponed: false } as const

test('a card shows its status colour', () => {
  expect(renderToStaticMarkup(<NodeDot node={{ ...card, status: 'open' }} />)).toContain('text-status-open')
  expect(renderToStaticMarkup(<NodeDot node={{ ...card, status: 'proto' }} />)).toContain('text-status-proto')
  expect(renderToStaticMarkup(<NodeDot node={card} />)).toContain('data-dot="decided"')
})

test('a stale card is red, whatever its status', () => {
  const html = renderToStaticMarkup(<NodeDot node={{ ...card, stale: true }} />)
  expect(html).toContain('text-status-stale')
  expect(html).toContain('data-dot="stale"')
})

test('a postponed card is split diagonally between its status colour and grey', () => {
  const html = renderToStaticMarkup(<NodeDot node={{ ...card, postponed: true }} />)
  expect(html).toContain('text-status-decided')
  expect(html).toContain('fill-muted-foreground')
  expect(html).toContain('<path')
  expect(html).toContain('data-dot="postponed"')
})

test('an option, a source and an excerpt take the colour of their kind', () => {
  for (const kind of ['option', 'source', 'excerpt'] as const) {
    const html = renderToStaticMarkup(<NodeDot node={{ ...card, kind, stale: true }} />)
    expect(html).toContain(`text-kind-${kind}`)
    expect(html).toContain(`data-dot="${kind}"`)
  }
})

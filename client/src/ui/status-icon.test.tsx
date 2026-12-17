import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { StatusIcon } from './status-icon.tsx'

test('each status has its own icon and its own colour role', () => {
  const open = renderToStaticMarkup(<StatusIcon status="open" />)
  const proto = renderToStaticMarkup(<StatusIcon status="proto" />)
  const decided = renderToStaticMarkup(<StatusIcon status="decided" />)
  expect(open).toContain('text-status-open')
  expect(proto).toContain('text-status-proto')
  expect(decided).toContain('text-status-decided')
  // An open card is a ring, a proto card adds a half disc, and a decided card is a disc with a check.
  expect(open).not.toContain('<path')
  expect(proto).toContain('<path')
  expect(decided).toContain('stroke-background')
  for (const [status, html] of [
    ['open', open],
    ['proto', proto],
    ['decided', decided],
  ] as const)
    expect(html).toContain(`aria-label="${status}"`)
})

import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { type Crumb, Crumbs } from './crumbs.tsx'

const path = (...labels: string[]): Crumb[] =>
  labels.map((label, index) => ({ label, href: index === labels.length - 1 ? undefined : `/map/${label.toLowerCase()}` }))

/** The markup of the one-line part of the breadcrumbs. */
const line = (html: string) =>
  html.slice(html.indexOf('data-crumbs="line"'), html.indexOf('data-crumbs="overlay"') > -1 ? html.indexOf('data-crumbs="overlay"') : undefined)

test('the home alone is one bold crumb that does not click, with no overlay', () => {
  const html = renderToStaticMarkup(<Crumbs trail={[{ label: 'Home' }]} />)
  expect(html).toContain('aria-current="page"')
  expect(html).not.toContain('<a')
  expect(html).toContain('font-semibold')
  expect(html).not.toContain('data-crumbs="overlay"')
})

test('a path of two segments has no overlay and no ellipsis', () => {
  const html = renderToStaticMarkup(<Crumbs trail={path('Home', 'A')} />)
  expect(html).not.toContain('data-crumbs="overlay"')
  expect(html).not.toContain('data-crumbs="ellipsis"')
})

test('a path starts at Home, links every crumb above the open card, and cuts each label with its full text on hover', () => {
  const html = renderToStaticMarkup(
    <Crumbs trail={[{ label: 'Home', href: '/map' }, { label: 'Parent <card>', href: '/map/p' }, { label: 'Open card' }]} />,
  )
  const shown = line(html)
  expect(shown).toContain('<a class="min-w-0 truncate hover:text-foreground" href="/map" title="Home">Home</a>')
  expect(shown).toContain('href="/map/p"')
  expect(shown).toContain('title="Parent &lt;card&gt;"')
  expect(shown.match(/<a /g)).toHaveLength(2)
  expect(shown).toContain('aria-current="page"')
  expect(shown).toContain('truncate')
  expect(shown).not.toContain('data-crumbs="ellipsis"')
})

test('a card four levels deep shows Home, an ellipsis and the last two segments, and a third segment only in a wide pane', () => {
  const html = renderToStaticMarkup(<Crumbs trail={path('Home', 'L1', 'L2', 'L3', 'L4')} />)
  const shown = line(html)
  expect(shown).toContain('data-crumbs="ellipsis"')
  expect(shown).not.toContain('>L1<')
  // The third segment is cut from a narrow pane and shown from 700 pixels.
  expect(shown).toMatch(/hidden @\[700px\]:flex[^"]*"[^>]*>(?:(?!<li).)*>L2</)
  expect(shown).toMatch(/>L3</)
  expect(shown).toMatch(/>L4</)
  // The ellipsis stays in a wide pane, because L1 is still hidden there.
  expect(shown).not.toContain('@[700px]:hidden')
})

test('the ellipsis leaves a wide pane when the third segment is the only hidden one', () => {
  const shown = line(renderToStaticMarkup(<Crumbs trail={path('Home', 'A', 'B', 'C')} />))
  expect(shown).toContain('data-crumbs="ellipsis"')
  expect(shown).toContain('@[700px]:hidden')
})

test('the overlay lists the full path, every segment above the open card clicks, and the open card does not', () => {
  const html = renderToStaticMarkup(<Crumbs trail={path('Home', 'L1', 'L2', 'L3', 'L4')} />)
  const overlay = html.slice(html.indexOf('data-crumbs="overlay"'))
  for (const label of ['Home', 'L1', 'L2', 'L3', 'L4']) expect(overlay).toContain(`>${label}<`)
  expect(overlay.match(/<a /g)).toHaveLength(4)
  expect(overlay).toContain('group-hover:flex')
  // The overlay sits under the line and never over it.
  expect(overlay).toContain('top-full')
})

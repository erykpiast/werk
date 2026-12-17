import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { Crumbs } from './crumbs.tsx'

test('the home alone is one bold crumb that does not click', () => {
  const html = renderToStaticMarkup(<Crumbs trail={[{ label: 'Home' }]} />)
  expect(html).toContain('aria-current="page"')
  expect(html).not.toContain('<a')
  expect(html).toContain('font-semibold')
})

test('a path starts at Home, links every crumb above the open card, and cuts each label with its full text on hover', () => {
  const html = renderToStaticMarkup(
    <Crumbs trail={[{ label: 'Home', href: '/map' }, { label: 'Parent <card>', href: '/map/p' }, { label: 'Open card' }]} />,
  )
  expect(html).toContain('<a class="min-w-0 truncate hover:text-foreground" href="/map" title="Home">Home</a>')
  expect(html).toContain('href="/map/p"')
  expect(html).toContain('title="Parent &lt;card&gt;"')
  expect(html.match(/<a /g)).toHaveLength(2)
  expect(html).toContain('aria-current="page"')
  expect(html).toContain('truncate')
})

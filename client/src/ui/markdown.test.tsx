import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { Markdown } from './markdown.tsx'

test('card text goes through the shared renderer, so a known id links to its card and markup in the text is escaped', () => {
  const html = renderToStaticMarkup(<Markdown text={'A **strong** word, see #how and <b>raw</b>.'} ids={new Set(['how'])} />)
  expect(html).toContain('<strong>strong</strong>')
  expect(html).toContain('href="/map/how"')
  expect(html).toContain('&lt;b&gt;raw&lt;/b&gt;')
  expect(html).not.toContain('<b>')
})

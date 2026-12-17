import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { Frame } from './frame.tsx'

test('the frame has a left pane with two header rows over a body, and one slot for the chat on the right', () => {
  const html = renderToStaticMarkup(
    <Frame crumbs={<i>crumbs</i>} tabs={<i>tabs</i>} search={<i>search</i>} handle={<i>handle</i>} chat={<i>chat</i>}>
      <i>body</i>
    </Frame>,
  )
  const order = ['crumbs', 'tabs', 'search', 'body', 'handle', 'data-pane="right"', 'chat</i>'].map((part) =>
    html.indexOf(part),
  )
  expect(order.every((at) => at > -1)).toBe(true)
  expect(order).toEqual([...order].sort((a, b) => a - b))
  expect(html).toContain('data-header-row="1"')
  expect(html).toContain('data-header-row="2"')
  expect(html).toContain('sticky')
  // The left pane is the container that decides how many breadcrumbs show.
  expect(html).toContain('@container')
  // Both panes keep their minimum widths, and the chat width comes from the property that the drag sets.
  expect(html).toContain('min-w-[480px]')
  expect(html).toContain('min-w-[320px]')
  expect(html).toContain('w-[var(--chat-width,384px)]')
})

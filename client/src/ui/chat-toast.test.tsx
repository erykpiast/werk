import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { ChatToast } from './chat-toast.tsx'

test('the toast is a status line with the reason, and it fades by itself', () => {
  const html = renderToStaticMarkup(<ChatToast text="Message not sent: server not reachable" />)
  expect(html).toContain('role="status"')
  expect(html).toContain('Message not sent: server not reachable')
  expect(html).toContain('werk-toast')
})

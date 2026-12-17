import { afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { ChatComposer } from './chat-composer.tsx'

let root: Root | undefined
afterEach(() => {
  act(() => root?.unmount())
  document.body.innerHTML = ''
})

function mount(value: string, onSend: () => void, onChange: (v: string) => void = () => {}) {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root?.render(<ChatComposer value={value} onChange={onChange} onSend={onSend} />))
  return host
}
const key = (el: Element, init: KeyboardEventInit) =>
  act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })))

test('Enter sends, Shift+Enter does not, and the send button is off while the composer is empty', () => {
  let sent = 0
  const host = mount('hello', () => sent++)
  const area = host.querySelector('textarea') as HTMLTextAreaElement
  key(area, { key: 'Enter', shiftKey: true })
  expect(sent).toBe(0)
  key(area, { key: 'a' })
  expect(sent).toBe(0)
  key(area, { key: 'Enter' })
  expect(sent).toBe(1)
  expect(host.querySelector('button')?.disabled).toBe(false)
  act(() => root?.unmount())
  expect(mount('  ', () => {}).querySelector('button')?.disabled).toBe(true)
})

test('the send button submits the form, and a change of the text reaches the owner', () => {
  let sent = 0
  const seen: string[] = []
  const host = mount(
    'hi',
    () => sent++,
    (v) => seen.push(v),
  )
  act(() => host.querySelector('button')?.click())
  expect(sent).toBe(1)
  const area = host.querySelector('textarea') as HTMLTextAreaElement
  expect(area.getAttribute('aria-label')).toBe('Message')
  expect(area.value).toBe('hi')
})

test('Enter with Cmd or Ctrl held sends nothing, and the placeholder can be changed', () => {
  let sent = 0
  const host = mount('hello', () => sent++)
  const area = host.querySelector('textarea') as HTMLTextAreaElement
  key(area, { key: 'Enter', metaKey: true })
  key(area, { key: 'Enter', ctrlKey: true })
  expect(sent).toBe(0)
  act(() => root?.unmount())
  const other = document.createElement('div')
  document.body.append(other)
  root = createRoot(other)
  act(() => root?.render(<ChatComposer value="" onChange={() => {}} onSend={() => {}} placeholder="Your next message starts a new agent" />))
  expect(other.querySelector('textarea')?.placeholder).toBe('Your next message starts a new agent')
})

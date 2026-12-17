import { afterEach, beforeEach, expect, test } from 'bun:test'
import { CHAT_WIDTH_KEY } from '@werk/headless'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { PaneHandle } from './pane-handle.tsx'

let root: Root | undefined
beforeEach(() => {
  localStorage.clear()
  document.documentElement.style.removeProperty('--chat-width')
  window.innerWidth = 1400
})
afterEach(() => {
  act(() => root?.unmount())
  document.body.innerHTML = ''
})

function mount(): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root?.render(<PaneHandle initialWidth={384} />))
  return host.querySelector('[role="separator"]') as HTMLElement
}

const press = (handle: HTMLElement, key: string) =>
  act(() => void handle.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })))

test('the handle is a focusable vertical separator that shows the chat width and its minimum', () => {
  const handle = mount()
  expect(handle.getAttribute('aria-orientation')).toBe('vertical')
  expect(handle.getAttribute('aria-valuenow')).toBe('384')
  expect(handle.getAttribute('aria-valuemin')).toBe('320')
  expect(handle.tabIndex).toBe(0)
})

test('a width that the browser kept is restored when the handle mounts', () => {
  localStorage.setItem(CHAT_WIDTH_KEY, '584')
  expect(mount().getAttribute('aria-valuenow')).toBe('584')
})

test('the arrow keys move the border in steps, keep the width and stop at the minimums', () => {
  const handle = mount()
  press(handle, 'ArrowLeft')
  expect(handle.getAttribute('aria-valuenow')).toBe('400')
  expect(document.documentElement.style.getPropertyValue('--chat-width')).toBe('400px')
  expect(localStorage.getItem(CHAT_WIDTH_KEY)).toBe('400')
  for (let i = 0; i < 40; i++) press(handle, 'ArrowRight')
  expect(handle.getAttribute('aria-valuenow')).toBe('320')
  for (let i = 0; i < 80; i++) press(handle, 'ArrowLeft')
  expect(handle.getAttribute('aria-valuenow')).toBe(String(1400 - 480))
})

test('a key that is not an arrow changes nothing', () => {
  const handle = mount()
  press(handle, 'a')
  expect(handle.getAttribute('aria-valuenow')).toBe('384')
  expect(localStorage.getItem(CHAT_WIDTH_KEY)).toBeNull()
})

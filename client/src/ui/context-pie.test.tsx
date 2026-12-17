import { afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { ContextPie, percentText } from './context-pie.tsx'

let root: Root | undefined
afterEach(() => {
  act(() => root?.unmount())
  document.body.innerHTML = ''
})

function mount(fill: number, window: number, onClear = () => {}, disabled = false) {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root?.render(<ContextPie fill={fill} window={window} disabled={disabled} onClear={onClear} />))
  return host
}
const pie = (host: HTMLElement) => host.querySelector('[data-slot="context-pie"]') as HTMLButtonElement

test('the pie is blue under a third, yellow from a third and red from two thirds, with the share in its name', () => {
  for (const [fill, band, name] of [
    [0, 'blue', 'Context 0% full'],
    [329_000, 'blue', 'Context 33% full'],
    [334_000, 'yellow', 'Context 33% full'],
    [667_000, 'red', 'Context 67% full'],
  ] as const) {
    const host = mount(fill, 1_000_000)
    expect(pie(host).dataset.band).toBe(band)
    expect(pie(host).getAttribute('aria-label')).toBe(name)
    act(() => root?.unmount())
  }
})

test('the wedge grows with the share', () => {
  const dash = (host: HTMLElement) => host.querySelector('[data-slot="context-pie-fill"]')?.getAttribute('stroke-dasharray')
  const half = dash(mount(100_000, 200_000))?.split(' ')
  expect(Number(half?.[0]) / Number(half?.[1])).toBeCloseTo(0.5)
})

test('a click opens a popover with the percentage and Clear context, and Clear context closes it and asks for the clear', () => {
  let cleared = 0
  const host = mount(500_000, 1_000_000, () => cleared++)
  expect(host.querySelector('[data-slot="context-popover"]')).toBeNull()
  act(() => pie(host).click())
  expect(host.querySelector('[data-slot="context-percent"]')?.textContent).toBe('50%')
  act(() => (host.querySelector('[data-slot="context-popover"] button') as HTMLButtonElement).click())
  expect(cleared).toBe(1)
  expect(host.querySelector('[data-slot="context-popover"]')).toBeNull()
})

test('Escape and a press outside close the popover', () => {
  const host = mount(1, 10)
  act(() => pie(host).click())
  act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
  expect(host.querySelector('[data-slot="context-popover"]')).toBeNull()
  act(() => pie(host).click())
  act(() => void document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
  expect(host.querySelector('[data-slot="context-popover"]')).toBeNull()
})

test('the clear button is disabled while a turn is open', () => {
  const host = mount(1, 10, () => {}, true)
  act(() => pie(host).click())
  expect((host.querySelector('[data-slot="context-popover"] button') as HTMLButtonElement).disabled).toBe(true)
})

test('the percentage rounds to a whole number', () => {
  expect(percentText(0.126)).toBe('13%')
  expect(percentText(1)).toBe('100%')
})

import { afterEach, expect, test } from 'bun:test'
import { reduceThread, type Thread, type ThreadAction } from '@werk/headless'
import type { ChatUpdate } from '@werk/wire'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { ChatHeader, tokenText } from './chat-header.tsx'

let root: Root | undefined
afterEach(() => {
  act(() => root?.unmount())
  document.body.innerHTML = ''
})

const up = (update: Record<string, unknown>, now = 1000): ThreadAction => ({
  type: 'update',
  update: { conversation: 'chat', ...update } as ChatUpdate,
  now,
})
const thread = (...actions: ThreadAction[]): Thread => actions.reduce(reduceThread, { loaded: true, turns: [] } as Thread)
const running = thread(
  up({ type: 'chat.turn_start', turn: 'ta' }, 1000),
  up({ type: 'chat.status', turn: 'ta', state: 'running a tool', seconds: 3, tokens: 2100 }, 4000),
)

function mount(t: Thread, now: number, onStop = () => {}) {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root?.render(<ChatHeader thread={t} now={now} onStop={onStop} />))
  return host
}
const stop = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('button[aria-label="Stop the turn"]')
const text = (host: HTMLElement) => host.querySelector('[data-turn-text]')?.textContent

test('a running turn shows a pulsing dot, the state, the seconds and the tokens', () => {
  const host = mount(running, 8000)
  expect(text(host)).toBe('running a tool · 7s · 2.1k tokens')
  expect(stop(host)?.dataset.icon).toBe('dot')
  expect(host.querySelector('[data-pulse]')?.className).toContain('animate-pulse')
  expect(host.querySelector('[data-turn-state]')?.getAttribute('data-turn-state')).toBe('running')
})

test('the pointer over the dot or over the state text turns the dot into a stop icon, and away turns it back', () => {
  const host = mount(running, 8000)
  // React reads the pointer entering and leaving from the over and out events.
  const move = (el: Element, type: 'pointerover' | 'pointerout') => act(() => void el.dispatchEvent(new PointerEvent(type, { bubbles: true })))
  move(host.querySelector('[data-turn-text]') as Element, 'pointerover')
  expect(stop(host)?.dataset.icon).toBe('stop')
  expect(host.querySelector('[data-pulse]')).toBeNull()
  move(host.querySelector('[data-turn-state]') as Element, 'pointerout')
  expect(stop(host)?.dataset.icon).toBe('dot')
})

test('keyboard focus on the dot turns it into a stop icon, and a click interrupts the turn', () => {
  let stopped = 0
  const host = mount(running, 8000, () => stopped++)
  const button = stop(host) as HTMLButtonElement
  act(() => button.focus())
  expect(button.dataset.icon).toBe('stop')
  act(() => button.blur())
  expect(button.dataset.icon).toBe('dot')
  act(() => button.click())
  expect(stopped).toBe(1)
})

test('with no turn running the dot is still, hovering shows nothing, and the header says idle', () => {
  const host = mount(thread(), 0)
  expect(stop(host)).toBeNull()
  expect(host.querySelector('[data-pulse="still"]')).not.toBeNull()
  act(() => void host.querySelector('[data-turn-state]')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })))
  expect(stop(host)).toBeNull()
  expect(text(host)).toBe('idle')
})

test('a turn that ended shows its duration and cost, and the header row holds the slots of the context and the model', () => {
  const ended = reduceThread(running, up({ type: 'chat.turn_end', turn: 'ta', ok: true, durationMs: 12_000, costUsd: 0.04 }))
  const host = mount(ended, 20_000)
  expect(text(host)).toBe('12s · $0.04')
  expect(host.querySelector('[data-slot="context"]')).not.toBeNull()
  expect(host.querySelector('[data-slot="model"]')).not.toBeNull()
  expect(host.firstElementChild?.className).toContain('border-t')
})

test('tokens show whole under a thousand and in thousands above', () => {
  expect(tokenText(0)).toBe('0')
  expect(tokenText(840)).toBe('840')
  expect(tokenText(2100)).toBe('2.1k')
})

function mountWith(t: Thread, now: number, props: { waiting?: boolean; dead?: boolean; background?: number }) {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root?.render(<ChatHeader thread={t} now={now} onStop={() => {}} {...props} />))
  return host
}

test('a waiting turn shows a still amber dot and reads waits for you', () => {
  const host = mountWith(running, 8000, { waiting: true })
  expect(text(host)).toBe('waits for you · 7s')
  expect(host.querySelector('[data-turn-state]')?.getAttribute('data-turn-state')).toBe('waiting')
  expect(host.querySelector('[data-pulse="still"]')?.className).toContain('bg-status-open')
  expect(host.querySelector('.animate-pulse')).toBeNull()
})

test('a dead conversation shows the dead mark beside the turn state', () => {
  const host = mountWith(thread(), 0, { dead: true })
  expect(host.querySelector('[data-dead]')?.textContent).toBe('dead')
  expect(mountWith(thread(), 0, {}).querySelector('[data-dead]')).toBeNull()
})

test('background tasks with no turn open read as running with a pulsing dot and no stop control', () => {
  const host = mountWith(thread(), 0, { background: 2 })
  expect(text(host)).toBe('background work runs')
  expect(host.querySelector('[data-turn-state]')?.getAttribute('data-turn-state')).toBe('running')
  expect(host.querySelector('.animate-pulse')).not.toBeNull()
  expect(stop(host)).toBeNull()
})

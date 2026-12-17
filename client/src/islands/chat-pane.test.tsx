import { afterEach, beforeEach, expect, test } from 'bun:test'
import { composeInChat, DRAFT_KEY } from '@werk/headless'
import type { ChatLine } from '@werk/wire'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { ChatPane } from './chat-pane.tsx'

/** A stand-in for the live channel. The page opens one, and the test sends its frames. */
class FakeSource {
  static last: FakeSource | undefined
  listeners = new Map<string, ((event: { data: string }) => void)[]>()
  constructor() {
    FakeSource.last = this
  }
  addEventListener(type: string, listener: (event: { data: string }) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }
  emit(type: string, data = '') {
    for (const listener of this.listeners.get(type) ?? []) listener({ data })
  }
}

interface Call {
  name: string
  body: Record<string, unknown>
  token: string | null
}

let calls: Call[]
let answers: Record<string, () => unknown>
let root: Root | undefined
const realFetch = globalThis.fetch
const realSource = (globalThis as { EventSource?: unknown }).EventSource
let scrollHeight = 0
/** What the server answers to an upload: a stored name, or a reason. A test may hold the answer back. */
let upload: (size: number) => Promise<Response>

beforeEach(() => {
  calls = []
  answers = {
    'chat.read': () => ({ messages: [], turns: [] }),
    'map.index': () => ({ nodes: [{ id: 'checkout-retry' }] }),
    'chat.send': () => ({ turn: 'x' }),
  }
  sessionStorage.clear()
  document.head.innerHTML = '<meta name="werk-token" content="tok123">'
  ;(globalThis as { EventSource?: unknown }).EventSource = FakeSource
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { get: () => scrollHeight, configurable: true })
  upload = async () => Response.json({ ok: true, result: { name: 'k1-0123456789ab.png' } })
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (String(url) === '/api/attachments') {
      const size = (init.body as Blob).size
      calls.push({ name: 'upload', body: { size }, token: new Headers(init.headers).get('x-werk-token') })
      return upload(size)
    }
    const name = String(url).replace('/api/', '')
    calls.push({ name, body: JSON.parse(String(init.body)), token: new Headers(init.headers).get('x-werk-token') })
    const answer = answers[name]
    if (!answer) throw new TypeError('network down')
    return Response.json({ ok: true, result: answer() })
  }) as typeof fetch
})
afterEach(() => {
  act(() => root?.unmount())
  document.body.innerHTML = ''
  document.head.innerHTML = ''
  globalThis.fetch = realFetch
  ;(globalThis as { EventSource?: unknown }).EventSource = realSource
  delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight
})

async function mount(card: string | null = 'checkout-retry') {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root?.render(<ChatPane card={card ?? undefined} />))
  await act(async () => void (await Bun.sleep(5)))
  return host
}
const live = (update: Record<string, unknown>) =>
  act(async () => void FakeSource.last?.emit('chat', JSON.stringify({ conversation: 'chat', ...update })))
const area = (host: HTMLElement) => host.querySelector('textarea') as HTMLTextAreaElement
async function type(host: HTMLElement, text: string) {
  const el = area(host)
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(el, text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const enter = (host: HTMLElement) =>
  act(async () => void area(host).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })))
const line = (extra: Partial<ChatLine>): ChatLine => ({ speaker: 'agent', at: '', session: 's', kind: 'spoken', text: '', ...extra })

test('the pane reads the conversation and the header index when it opens, and draws an empty one with starters', async () => {
  const host = await mount()
  expect(calls.map((c) => c.name).sort()).toEqual(['chat.read', 'map.index'])
  expect(host.querySelector('[data-state="empty"]')).not.toBeNull()
  expect(host.querySelector('[data-slot="status-lines"]')).not.toBeNull()
})

test('a starter fills the composer and sends nothing', async () => {
  const host = await mount()
  const starter = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Explain this card') as HTMLButtonElement
  await act(async () => starter.click())
  expect(area(host).value).toBe('Explain this card')
  expect(calls.some((c) => c.name === 'chat.send')).toBe(false)
  expect(host.querySelector('[data-state="empty"]')).not.toBeNull()
})

test('a message composed from the page fills the empty composer, goes after a typed draft, and sends nothing', async () => {
  const host = await mount()
  await act(async () => composeInChat(document, 'Propose the first decisions under this card'))
  expect(area(host).value).toBe('Propose the first decisions under this card')
  await type(host, 'My own words')
  await act(async () => composeInChat(document, 'Propose the first decisions under this card'))
  expect(area(host).value).toBe('My own words\nPropose the first decisions under this card')
  expect(calls.some((c) => c.name === 'chat.send')).toBe(false)
})

test('a message goes out with the open card, a short turn name and the token, shows at once, and the reply streams under it', async () => {
  const host = await mount('checkout-retry')
  await type(host, 'Make it three tries')
  await enter(host)

  const sent = calls.find((c) => c.name === 'chat.send')
  expect(sent?.token).toBe('tok123')
  expect(sent?.body).toMatchObject({ message: 'Make it three tries', card: 'checkout-retry' })
  const turn = String(sent?.body.turn)
  expect(turn).toMatch(/^[A-Za-z0-9_-]{1,40}$/)
  expect(area(host).value).toBe('')
  expect(host.querySelector(`[data-turn="${turn}"] [data-role="message"]`)?.textContent).toContain('Make it three tries')
  expect(host.querySelector('[data-state="empty"]')).toBeNull()

  await live({ type: 'chat.turn_start', turn })
  await live({ type: 'chat.status', turn, state: 'writing', seconds: 2, tokens: 840 })
  await live({ type: 'chat.token', turn, id: 'm1:0', text: 'Done, see #checkout-retry' })
  expect(host.querySelector('[data-turn-text]')?.textContent).toMatch(/^writing · \d+s · 840 tokens$/)
  expect(host.querySelector(`[data-turn="${turn}"] [data-part="streaming"] a`)?.getAttribute('href')).toBe('/map/checkout-retry')
  await live({ type: 'chat.block', turn, id: 'm1:0', kind: 'spoken', text: 'Done, see #checkout-retry' })
  await live({ type: 'chat.turn_end', turn, ok: true, durationMs: 12_000, costUsd: 0.04 })
  expect(host.querySelector(`[data-turn="${turn}"] [data-turn-end]`)?.textContent).toBe('12s · $0.04')
  expect(host.querySelector('[data-turn-text]')?.textContent).toBe('12s · $0.04')
})

test('a message from the home view names no card', async () => {
  const host = await mount(null)
  await type(host, 'hello')
  await enter(host)
  expect(calls.find((c) => c.name === 'chat.send')?.body).not.toHaveProperty('card')
})

test('a message the server refuses leaves the thread, its words return to the composer, and a toast gives the reason', async () => {
  delete answers['chat.send']
  const host = await mount()
  await type(host, 'Retry the build')
  await enter(host)
  expect(host.querySelector('[data-turn]')).toBeNull()
  expect(area(host).value).toBe('Retry the build')
  expect(host.querySelector('[role="status"][data-toast]')?.textContent).toContain('Message not sent: server not reachable')
})

test('a refusal with a reason of the server shows that reason', async () => {
  answers['chat.send'] = () => {
    throw new Error('unused')
  }
  globalThis.fetch = (async () =>
    Response.json({ ok: false, error: 'the turn name is in use', code: 'bad-request' }, { status: 400 })) as unknown as typeof fetch
  const host = await mount()
  await type(host, 'hi')
  await enter(host)
  expect(host.querySelector('[data-toast]')?.textContent).toContain('Message not sent: the turn name is in use')
})

test('a second message sent during a reply waits, and the late part of the first reply lands above it', async () => {
  const host = await mount()
  await type(host, 'first')
  await enter(host)
  const first = String(calls.find((c) => c.name === 'chat.send')?.body.turn)
  await live({ type: 'chat.turn_start', turn: first })
  await live({ type: 'chat.block', turn: first, id: 'a1', kind: 'spoken', text: 'part one' })
  await type(host, 'second')
  await enter(host)
  expect(host.querySelectorAll('[data-waiting]')).toHaveLength(1)
  await live({ type: 'chat.block', turn: first, id: 'a2', kind: 'spoken', text: 'part two' })
  const turns = [...host.querySelectorAll('[data-turn]')]
  expect(turns).toHaveLength(2)
  expect(turns[0]?.textContent).toContain('part two')
  expect(turns[1]?.textContent).not.toContain('part two')
  expect(turns[1]?.querySelector('[data-waiting]')).not.toBeNull()
})

test('the stop icon interrupts the running turn', async () => {
  const host = await mount()
  await live({ type: 'chat.turn_start', turn: 'agent-1' })
  answers['chat.interrupt'] = () => ({ stopped: true })
  const stop = host.querySelector('button[aria-label="Stop the turn"]') as HTMLButtonElement
  await act(async () => stop.click())
  expect(calls.filter((c) => c.name === 'chat.interrupt')).toHaveLength(1)
  expect(calls.find((c) => c.name === 'chat.interrupt')?.token).toBe('tok123')
})

test('a stored conversation draws its turns, and its tool calls collapse into one line', async () => {
  answers['chat.read'] = () => ({
    messages: [
      line({ speaker: 'person', text: 'look', turn: 'ta' }),
      line({ kind: 'tool_call', text: 'Read {"file_path":"a.ts"}', turn: 'ta' }),
      line({ kind: 'tool_result', text: 'x', turn: 'ta' }),
      line({ kind: 'tool_call', text: 'Bash {"command":"ls"}', turn: 'ta' }),
      line({ kind: 'tool_call', text: 'Task {}', turn: 'ta' }),
      line({ text: 'done', turn: 'ta' }),
    ],
    turns: [],
  })
  const host = await mount()
  expect(host.querySelector('[data-run-line]')?.textContent).toBe('Task')
  expect(host.querySelector('[data-run]')?.textContent).toContain('3 calls')
  expect(host.querySelector('[data-state="empty"]')).toBeNull()
})

test('a conversation that cannot be read shows the failed state, and a retry reads it again', async () => {
  let up = false
  answers['chat.read'] = () => {
    if (!up) throw new Error('unused')
    return { messages: [], turns: [] }
  }
  globalThis.fetch = (async (url: string) => {
    const name = String(url).replace('/api/', '')
    if (name === 'chat.read' && !up) return Response.json({ ok: false, error: 'the core is starting', code: 'internal' }, { status: 500 })
    return Response.json({ ok: true, result: name === 'chat.read' ? { messages: [], turns: [] } : { nodes: [] } })
  }) as unknown as typeof fetch
  const host = await mount()
  expect(host.querySelector('[data-state="failed"]')?.textContent).toContain('the core is starting')
  up = true
  const retry = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Try again') as HTMLButtonElement
  await act(async () => retry.click())
  await act(async () => void (await Bun.sleep(5)))
  expect(host.querySelector('[data-state="empty"]')).not.toBeNull()
})

test('an edit that Vite cannot apply stashes the draft, and the next load takes it back into the composer', async () => {
  const host = await mount()
  await type(host, 'half a thought')
  let reloaded = 0
  const real = Object.getOwnPropertyDescriptor(window.location, 'reload')
  Object.defineProperty(window.location, 'reload', { value: () => reloaded++, configurable: true })
  await act(async () => void FakeSource.last?.emit('reload'))
  expect(sessionStorage.getItem(DRAFT_KEY)).toBe('half a thought')
  expect(reloaded).toBe(1)
  if (real) Object.defineProperty(window.location, 'reload', real)

  act(() => root?.unmount())
  document.body.innerHTML = ''
  const again = await mount()
  expect(area(again).value).toBe('half a thought')
  expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull()
})

test('the log opens at the newest message, and follows new messages only while the person is near the bottom', async () => {
  scrollHeight = 1000
  answers['chat.read'] = () => ({ messages: [line({ speaker: 'person', text: 'old', turn: 'ta' }), line({ text: 'reply', turn: 'ta' })], turns: [] })
  const host = await mount()
  const log = host.querySelector('[data-slot="chat-log"]') as HTMLElement
  expect(log.scrollTop).toBe(1000)

  // The person scrolls up to read: a new message does not pull the log down.
  log.scrollTop = 100
  await act(async () => void log.dispatchEvent(new Event('scroll', { bubbles: true })))
  scrollHeight = 1400
  await live({ type: 'chat.block', turn: 'ta', id: 'n1', kind: 'spoken', text: 'new' })
  expect(log.scrollTop).toBe(100)

  // Back near the bottom, it follows again.
  log.scrollTop = 1390
  await act(async () => void log.dispatchEvent(new Event('scroll', { bubbles: true })))
  scrollHeight = 1800
  await live({ type: 'chat.block', turn: 'ta', id: 'n2', kind: 'spoken', text: 'newer' })
  expect(log.scrollTop).toBe(1800)
})

const pastePng = (host: HTMLElement, name = 'shot.png', type = 'image/png', size = 3) => {
  const event = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown }
  event.clipboardData = { files: [new File([new Uint8Array(size)], name, { type })] }
  return act(async () => void area(host).dispatchEvent(event))
}
const chips = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>('[data-chip]')]
const sentCalls = () => calls.filter((c) => c.name === 'chat.send')

test('a pasted image puts its token in the text, shows a chip, uploads at once with the token, and the send carries the stored name', async () => {
  const host = await mount()
  await type(host, 'look ')
  area(host).setSelectionRange(5, 5)
  await pastePng(host)
  expect(area(host).value).toBe('look [Image #1]')
  expect(calls.filter((c) => c.name === 'upload')).toEqual([{ name: 'upload', body: { size: 3 }, token: 'tok123' }])
  expect(chips(host).map((c) => c.dataset.chip)).toEqual(['stored'])
  await enter(host)
  expect(sentCalls()[0]?.body).toMatchObject({ message: 'look [Image #1]', images: [{ token: '[Image #1]', name: 'k1-0123456789ab.png' }] })
  expect(chips(host)).toEqual([])
  expect(host.querySelector('[data-image="[Image #1]"] img')?.getAttribute('src')).toBe('/api/attachments/k1-0123456789ab.png')
})

test('the send waits for a running upload', async () => {
  let release: (response: Response) => void = () => {}
  const host = await mount()
  upload = () => new Promise<Response>((resolve) => (release = resolve))
  await type(host, 'see')
  await pastePng(host)
  expect(chips(host).map((c) => c.dataset.chip)).toEqual(['uploading'])
  await enter(host)
  expect(sentCalls()).toEqual([])
  await act(async () => release(Response.json({ ok: true, result: { name: 'k2-0123456789ab.png' } })))
  await act(async () => void (await Bun.sleep(5)))
  expect(sentCalls()[0]?.body).toMatchObject({ images: [{ token: '[Image #1]', name: 'k2-0123456789ab.png' }] })
})

test('an image the server refuses shows its reason on its chip and is not sent, and its token leaves the text', async () => {
  const host = await mount()
  upload = async () => Response.json({ ok: false, error: 'the file is not a PNG, JPEG, GIF or WebP image', code: 'bad-request' }, { status: 400 })
  await type(host, 'x')
  await pastePng(host, 'notes.png')
  expect(chips(host).map((c) => c.dataset.chip)).toEqual(['refused'])
  expect(chips(host)[0]?.textContent).toContain('not a PNG, JPEG, GIF or WebP image')
  await enter(host)
  expect(sentCalls()[0]?.body.images).toBeUndefined()
  expect(sentCalls()[0]?.body.message).toBe('x')
})

test('an image over the limit is refused on its chip before any upload', async () => {
  const host = await mount()
  await pastePng(host, 'big.png', 'image/png', 20 * 1024 * 1024 + 1)
  expect(chips(host)[0]?.textContent).toContain('larger than 20 MB')
  expect(calls.some((c) => c.name === 'upload')).toBe(false)
})

test('removing a chip removes its token and renumbers the rest', async () => {
  const host = await mount()
  await pastePng(host)
  await pastePng(host)
  expect(area(host).value).toBe('[Image #1][Image #2]')
  await act(async () => void host.querySelector<HTMLElement>('[aria-label="Remove image 1"]')?.click())
  expect(area(host).value).toBe('[Image #1]')
  expect(chips(host)).toHaveLength(1)
})

test('a stored message shows each image under its number', async () => {
  answers['chat.read'] = () => ({
    messages: [
      line({
        speaker: 'person',
        kind: 'tooling',
        text: '[Image #1] is the image at /p/.werk/attachments/k3-0123456789ab.png\nOpen each image',
        turn: 't1',
      }),
      line({ speaker: 'person', text: 'look [Image #1]', turn: 't1' }),
    ],
    turns: [],
  })
  const host = await mount()
  expect(host.querySelector('[data-image="[Image #1]"] img')?.getAttribute('src')).toBe('/api/attachments/k3-0123456789ab.png')
})

test('a click on an offered reply sends it as a button message with the open card, keeps the draft, and the next message removes the buttons', async () => {
  const host = await mount('checkout-retry')
  await type(host, 'half a thought')
  await live({ type: 'chat.turn_start', turn: 'a1' })
  await live({ type: 'chat.block', turn: 'a1', id: 'a1:0', kind: 'spoken', text: 'Done.\nNext: reply "go, 1" or "go, 2".' })
  await live({ type: 'chat.turn_end', turn: 'a1', ok: true, durationMs: 1000, costUsd: null })
  const buttons = [...host.querySelectorAll<HTMLButtonElement>('[data-next-reply]')]
  expect(buttons.map((b) => b.textContent)).toEqual(['go, 1', 'go, 2'])

  await act(async () => buttons[0]?.click())
  const sent = calls.find((c) => c.name === 'chat.send')
  expect(sent?.body).toMatchObject({ message: 'go, 1', card: 'checkout-retry', via: 'next-button' })
  expect(area(host).value).toBe('half a thought')
  expect(host.querySelector('[data-next-reply]')).toBeNull()
})

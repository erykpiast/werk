// #chat-history: the table and the read-only panel, in the DOM of the tests. The server's two
// routes and the chat pane's renderer are stand-ins.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { createChatHistory } from '../web/chat-history.js'
import { waitFor } from './test/harness.ts'

const at = (i: number) => new Date(Date.UTC(2026, 11, 26, 10, 0, i)).toISOString()
const chat = (name: string, extra: object = {}) => ({
  name,
  kind: 'chat',
  home: null,
  title: `title of ${name}`,
  turns: 1,
  lines: 2,
  lastAt: at(1),
  preview: 'latest reply',
  status: 'idle',
  dead: false,
  background: 0,
  ...extra,
})

const g = globalThis as any
let realFetch: unknown
let requests: Array<[string, unknown]>
let chats: object[]

beforeEach(() => {
  realFetch = g.fetch
  requests = []
  chats = [chat('busy', { status: 'running' }), chat('mine', { home: 'v0' }), chat('other', { home: 'how' })]
  g.fetch = async (url: string, init?: unknown) => {
    requests.push([url, init])
    const body = url.startsWith('/api/chats/log')
      ? { messages: [{ at: at(1), from: 'agent', text: 'from the log' }], start: 0, more: false, lines: 1, turns: 0 }
      : { chats }
    return { ok: true, json: async () => body }
  }
})

afterEach(() => {
  g.fetch = realFetch
})

async function mounted() {
  const header = document.createElement('header')
  const host = document.createElement('div')
  document.body.append(header, host)
  const ended: string[] = []
  const add = (tab: { logEl: HTMLElement }, m: { text: string }) => {
    tab.logEl.insertAdjacentHTML('beforeend', `<div class="msg">${m.text}<div class="next-btns"><button>go</button></div></div>`)
  }
  const view = createChatHistory({
    host,
    header,
    draw: {
      tab: (name: string, logEl: HTMLElement) => ({ name, logEl }),
      add,
      addAll: (tab: { logEl: HTMLElement }, messages: { text: string }[]) => {
        for (const m of messages) add(tab, m)
      },
      delta: () => {},
      settle: (tab: any) => ended.push(tab.name),
    },
    isOpen: (name: string) => name === 'mine',
    openCard: () => {},
  })
  host.append(view.el)
  view.mount()
  await waitFor(() => view.el.querySelector('[data-ch-row]'), 'the rows')
  const names = () => [...view.el.querySelectorAll('[data-ch-row]')].map((r: any) => r.dataset.chRow)
  const panel = host.querySelector('.ch-panel') as HTMLElement
  const open = async (name: string) => {
    ;(view.el.querySelector(`[data-ch-row="${name}"] .ch-name`) as HTMLElement).click()
    await waitFor(() => panel.textContent?.includes('from the log'), 'the log')
  }
  return { view, names, panel, open, ended }
}

describe('the chats in Flow', () => {
  test('a row shows its state, and only a running one a preview', async () => {
    const { view } = await mounted()
    const state = (name: string) => view.el.querySelector(`[data-ch-row="${name}"] .ch-st`)!.textContent
    expect([state('busy'), state('mine'), state('other')]).toEqual(['running', 'open', 'parked'])
    expect(view.el.querySelectorAll('.ch-preview')).toHaveLength(1)
  })

  test('the list follows the scope, the state pills and the search', async () => {
    const { view, names } = await mounted()
    view.setScope(new Set(['v0']))
    expect(names()).toEqual(['mine'])
    view.setScope(null)
    ;(view.el.querySelector('[data-ch-state="parked"]') as HTMLElement).click()
    expect(names()).toEqual(['other'])
    ;(view.el.querySelector('[data-ch-state="all"]') as HTMLElement).click()
    const search = view.el.querySelector('.ch-search') as HTMLInputElement
    search.value = 'of busy'
    search.dispatchEvent(new Event('input'))
    expect(names()).toEqual(['busy'])
  })

  test('the panel has no next-action button, and takes new lines of its own chat only', async () => {
    const { view, panel, open, ended } = await mounted()
    await open('busy')
    expect(panel.hidden).toBe(false)
    expect(panel.querySelector('.next-btns')).toBeNull()
    view.onChat({ convo: 'busy', from: 'agent', at: at(5), text: 'a new line' })
    view.onChat({ convo: 'mine', from: 'agent', at: at(5), text: 'a line elsewhere' })
    expect(panel.textContent).toContain('a new line')
    expect(panel.textContent).not.toContain('a line elsewhere')
    expect(panel.querySelector('.next-btns')).toBeNull()
    expect(ended).toEqual([])
    view.onStatus({ convo: 'busy', state: 'idle' })
    expect(ended).toEqual(['busy'])
  })

  test('it only reads', async () => {
    const { view, open } = await mounted()
    await open('mine')
    view.refresh()
    await waitFor(() => requests.length >= 4, 'the second read')
    for (const [url, init] of requests) {
      expect(url).toStartWith('/api/chats')
      expect(init).toBeUndefined()
    }
  })

  test('Escape closes the panel only while the focus is in the list or the panel', async () => {
    const { panel, open } = await mounted()
    await open('mine')
    const pressEscape = () => new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    document.body.dispatchEvent(pressEscape())
    expect(panel.hidden).toBe(false)
    let reached = false
    const listener = () => {
      reached = true
    }
    document.addEventListener('keydown', listener)
    panel.dispatchEvent(pressEscape())
    document.removeEventListener('keydown', listener)
    expect(panel.hidden).toBe(true)
    expect(reached).toBe(false)
  })

  // #ui-flow-tabs-address
  test('each choice of the person is told, and a search only replaces the last one', async () => {
    const { view, panel, open } = await mounted()
    const told: Array<[object, boolean?]> = []
    view.watch((now: object, replace?: boolean) => told.push([now, replace]))
    ;(view.el.querySelector('[data-ch-state="parked"]') as HTMLElement).click()
    const search = view.el.querySelector('.ch-search') as HTMLInputElement
    search.value = 'other'
    search.dispatchEvent(new Event('input'))
    await open('other')
    ;(panel.querySelector('.ch-close') as HTMLElement).click()
    expect(told).toEqual([
      [{ state: 'parked', q: '', all: false, log: '' }, false],
      [{ state: 'parked', q: 'other', all: false, log: '' }, true],
      [{ state: 'parked', q: 'other', all: false, log: 'other' }, false],
      [{ state: 'parked', q: 'other', all: false, log: '' }, false],
    ])
  })

  test('it shows what an address names, and opens a log once the list is read', async () => {
    const { view, names, panel } = await mounted()
    view.setView({ state: 'parked', q: 'other', all: false, log: 'other' })
    await waitFor(() => panel.textContent?.includes('from the log'), 'the log')
    expect(names()).toEqual(['other'])
    expect(panel.hidden).toBe(false)
    view.setView({ state: 'all', q: '', all: false, log: '' })
    expect(names()).toHaveLength(3)
    expect(panel.hidden).toBe(true)
  })

  test('the panel hides while the list is off the screen', async () => {
    const { view, panel, open } = await mounted()
    await open('mine')
    view.unmount()
    expect(panel.hidden).toBe(true)
    view.mount()
    expect(panel.hidden).toBe(false)
  })
})

/**
 * The drawer's live log preview (#ui-board): what it shows while it reads a log again.
 */
import { afterEach, expect, test } from 'bun:test'
import { initBoard, mountBoard, onTicketLog, redrawDrawer, showTicket, unmountBoard } from '../web/board.js'

const realFetch = globalThis.fetch
/** EasyPrivacy, on by default in common ad blockers, blocks every address that holds this. */
const BLOCKED = '/log?id='
afterEach(() => {
  unmountBoard()
  showTicket(null)
  globalThis.fetch = realFetch
})

test('a preview that reads its log again keeps its lines until the answer comes', async () => {
  const ticket = { id: 'r/01', run: 'r', title: 't', column: 'building', live: true, log: 'live.jsonl', blockedBy: [], text: { cites: [] } }
  const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body)))
  let answer: (() => void) | undefined
  let reads = 0
  globalThis.fetch = ((url: string) => {
    if (url.startsWith('/api/board')) return json({ tickets: [ticket], columns: {}, plans: [] })
    if (!url.startsWith('/api/ticket/log')) return new Promise(() => {})
    if (url.includes(BLOCKED)) return Promise.reject(new TypeError('blocked by the browser'))
    reads++
    const body = { lines: [{ text: 'first line' }], offset: 10 }
    if (reads === 1) return json(body)
    return new Promise((resolve) => (answer = () => resolve(new Response(JSON.stringify(body)))))
  }) as typeof fetch
  const root = document.body.appendChild(document.createElement('div'))
  const drawer = document.body.appendChild(document.createElement('div'))
  initBoard({ root, drawer, md: (s: string) => s, knows: () => false, openCard() {}, titleOf: () => undefined })
  await mountBoard()
  showTicket('r/01')
  await Bun.sleep(10)
  const box = () => drawer.querySelector('.td-log')!.textContent
  expect(box()).toContain('first line')

  onTicketLog({ id: 'r/01', from: 20, reset: false, lines: [{ text: 'later', end: 30 }] }) // a gap
  redrawDrawer()
  expect(reads).toBe(2)
  expect(box()).toContain('first line')
  answer!()
  await Bun.sleep(10)
})

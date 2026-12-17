import { afterEach, expect, test } from 'bun:test'
import type { BoardView, Column, Ticket, TicketDetail } from '@werk/wire'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { BoardPage, type BoardPageProps } from './board.tsx'

let root: Root | undefined
afterEach(() => {
  act(() => root?.unmount())
  document.body.innerHTML = ''
})

function mount(element: React.ReactElement): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root?.render(element))
  return host
}

const ticket = (id: string, column: Column, fields: Partial<Ticket> = {}): Ticket => ({
  id,
  title: `title of ${id}`,
  blockedBy: [],
  touches: [],
  cites: {},
  column,
  reason: '',
  builds: 0,
  passes: 0,
  cost: 0,
  spent: 0,
  free: 0,
  cap: 5,
  fingerprints: [],
  repeat: 0,
  masked: [],
  rulings: [],
  waived: [],
  blocks: 0,
  advice: [],
  ...fields,
})
const board = (tickets: Ticket[], fields: Partial<BoardView> = {}): BoardView => ({
  tickets,
  runs: [],
  obligations: [],
  decisions: [],
  pulsing: [],
  setAside: [],
  target: null,
  ...fields,
})
const props = (view: BoardView, over: Partial<BoardPageProps> = {}): BoardPageProps => ({ board: view, railFolded: false, actions: {}, ...over })
const run = { id: 'r1', subtree: 'w', pid: 10, stamp: { commit: 'c' }, startedAt: 't', mainChecks: [], cost: 0, arbiter: { gap: 0, dispute: 0 } }
const detail: TicketDetail = {
  id: 'w/02',
  brief: { whatToBuild: 'Show the board.', criteria: ['Five columns.'], cites: ['ui-board'], touches: ['board view'], checks: ['test', 'e2e'] },
  log: [JSON.stringify({ at: '2026-01-01T10:00:00.000Z', type: 'text', text: 'hello' })],
  decisions: { started: true, cards: [], followed: ['ui-board'] },
}

test('the board has five columns with the placed tickets in them, each column at least 200 pixels wide', () => {
  const html = renderToStaticMarkup(<BoardPage {...props(board([ticket('w/01', 'ready'), ticket('w/02', 'done')]))} />)
  for (const column of ['blocked', 'ready', 'building', 'merging', 'done']) expect(html).toContain(`data-column-box="${column}"`)
  expect(html).toContain('minmax(200px,1fr)')
  expect(html).toContain('overflow-x-auto')
  expect(html).toMatch(/data-column-box="ready"[\s\S]*data-ticket="w\/01"[\s\S]*data-column-box="merging"/)
  expect(html).toMatch(/data-column-box="done"[\s\S]*data-ticket="w\/02"/)
})

test('a card has two rows: the live dot, the id and the counts, then the title cut at two lines with its full text on hover', () => {
  const tickets = [ticket('w/01', 'building', { title: 'A long title', spent: 2, blockedBy: ['w/09'] }), ticket('w/02', 'building')]
  const html = renderToStaticMarkup(<BoardPage {...props(board(tickets, { pulsing: ['w/01'] }))} />)
  const first = html.slice(html.indexOf('data-ticket="w/01"'), html.indexOf('data-ticket="w/02"'))
  expect(first).toContain('data-live-dot')
  expect(first.indexOf('data-live-dot')).toBeLessThan(first.indexOf('>w/01<'))
  expect(first).toContain('data-count="retries"')
  expect(first).toContain('data-count="blocked"')
  expect(first).toContain('line-clamp-2')
  expect(first).toContain('title="A long title"')
  expect(html.slice(html.indexOf('data-ticket="w/02"'))).not.toContain('data-live-dot')
})

test('the drawer opens under the board with the full title, the state chip and the brief, and each column holds two cards and scrolls', () => {
  const tickets = [
    ticket('w/01', 'building'),
    ticket('w/02', 'blocked', { title: 'The whole title of the ticket', blockedBy: ['w/01'] }),
    ticket('w/03', 'blocked', { blockedBy: ['w/02'] }),
  ]
  const html = renderToStaticMarkup(<BoardPage {...props(board(tickets), { openId: 'w/02', detail })} />)
  expect(html.indexOf('data-board="columns"')).toBeLessThan(html.indexOf('data-drawer="w/02"'))
  expect(html).toContain('max-h-36')
  expect(html).toContain('data-chip-state="blocked"')
  expect(html).toContain('The whole title of the ticket')
  expect(html).toContain('Show the board.')
  expect(html).toContain('Five columns.')
  expect(html).toContain('data-chip="w/01"')
  expect(html).toContain('data-chip="w/03"')
  expect(html).toContain('href="/map/ui-board"')
  expect(html).toContain('board view')
  expect(html).toContain('make test, make e2e')
  expect(html).toContain('No new card')
  expect(html).toContain('#ui-board')
})

test('a ticket with no blocker shows an empty slot, and a ticket without a file says so', () => {
  const html = renderToStaticMarkup(
    <BoardPage {...props(board([ticket('w/01', 'ready')]), { openId: 'w/01', detail: { ...detail, id: 'w/01', brief: null } })} />,
  )
  expect(html).toContain('none')
  expect(html).toContain('The ticket file is not on this machine.')
  expect(renderToStaticMarkup(<BoardPage {...props(board([ticket('w/01', 'ready')]), { openId: 'w/01' })} />)).toContain('Loading the brief')
})

test('a building ticket shows its live log with the full time of each line, and a ticket in another column shows none', () => {
  const html = renderToStaticMarkup(
    <BoardPage {...props(board([ticket('w/01', 'building')], { pulsing: ['w/01'] }), { openId: 'w/01', detail: { ...detail, id: 'w/01' } })} />,
  )
  expect(html).toContain('data-log')
  expect(html).toContain('2026-01-01T10:00:00.000Z')
  expect(html).toContain('says: hello')
  expect(html).toContain('a builder session runs now')
  expect(renderToStaticMarkup(<BoardPage {...props(board([ticket('w/01', 'ready')]), { openId: 'w/01', detail })} />)).not.toContain('data-log')
})

test('an archived ticket shows who archived it and why in its drawer and on its card, and offers no archive', () => {
  const archived = ticket('w/01', 'ready', { archived: { by: 'plan', reason: 'no longer needed' } })
  const html = renderToStaticMarkup(<BoardPage {...props(board([archived]), { openId: 'w/01', detail, actions: { onArchive: () => {} } })} />)
  expect(html).toContain('Archived by plan: no longer needed')
  expect(html).toContain('data-tag="archived"')
  expect(html).not.toContain('data-action="archive"')
})

test('the decisions section marks each card as recorded, proposal, accepted or gone, and a ticket no build started has none', () => {
  const cards: TicketDetail['decisions'] = {
    started: true,
    followed: [],
    cards: (['recorded', 'proposal', 'accepted', 'gone'] as const).map((state) => ({ id: `d-${state}`, rule: `rule ${state}`, state })),
  }
  const html = renderToStaticMarkup(
    <BoardPage {...props(board([ticket('w/01', 'ready')]), { openId: 'w/01', detail: { ...detail, decisions: cards } })} />,
  )
  for (const state of ['recorded', 'proposal', 'accepted', 'gone']) expect(html).toContain(`data-tag="${state}"`)
  expect(html).toContain('href="/map/d-accepted"')
  expect(html).not.toContain('href="/map/d-gone"')
  const none = renderToStaticMarkup(
    <BoardPage
      {...props(board([ticket('w/01', 'ready')]), { openId: 'w/01', detail: { ...detail, decisions: { started: false, cards: [], followed: [] } } })}
    />,
  )
  expect(none).not.toContain('data-section="decisions"')
})

test('a message shows above the board', () => {
  expect(renderToStaticMarkup(<BoardPage {...props(board([]), { message: 'The ticket w/09 is not there.' })} />)).toContain(
    'The ticket w/09 is not there.',
  )
})

test('a click on a card opens its drawer, a click with a modifier key does not, and the trigger icon builds only inside a run', () => {
  const opened: string[] = []
  const triggered: string[] = []
  const tickets = [ticket('w/01', 'ready')]
  const actions = { onOpen: (id: string) => opened.push(id), onTrigger: (id: string) => triggered.push(id) }
  const host = mount(<BoardPage {...props(board(tickets), { actions })} />)
  expect(host.querySelector('[data-trigger]')).toBeNull()
  act(() => host.querySelector<HTMLElement>('[data-text="title"]')?.click())
  act(() =>
    host.querySelector<HTMLElement>('[data-ticket]')?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true })),
  )
  expect(opened).toEqual(['w/01'])

  act(() => root?.render(<BoardPage {...props(board(tickets, { runs: [run] }), { actions })} />))
  act(() => host.querySelector<HTMLElement>('[data-trigger="w/01"]')?.click())
  expect(triggered).toEqual(['w/01'])
  expect(opened).toEqual(['w/01'])
})

test('a drop on a card or on a column reports the dragged ticket and the target, and a card of another column is not draggable', () => {
  const drops: unknown[] = []
  const tickets = [ticket('w/01', 'ready'), ticket('w/02', 'ready'), ticket('w/03', 'blocked')]
  const host = mount(<BoardPage {...props(board(tickets), { actions: { onDrop: (dragged, target) => drops.push([dragged, target]) } })} />)
  expect(host.querySelector('[data-ticket="w/01"]')?.getAttribute('draggable')).toBe('true')
  expect(host.querySelector('[data-ticket="w/03"]')?.getAttribute('draggable')).toBe('false')
  const drop = (selector: string) => {
    const data = new DataTransfer()
    data.setData('text/plain', 'w/02')
    const event = new Event('drop', { bubbles: true, cancelable: true }) as Event & { dataTransfer: DataTransfer }
    event.dataTransfer = data
    act(() => void host.querySelector(selector)?.dispatchEvent(event))
  }
  drop('[data-ticket="w/01"]')
  drop('[data-column-box="building"]')
  expect(drops).toEqual([
    ['w/02', { column: 'ready', before: 'w/01' }],
    ['w/02', { column: 'building' }],
  ])
})

test('the archive asks for a reason, refuses an empty one, says an agent can restore it, and then archives', () => {
  const archived: [string, string][] = []
  const host = mount(
    <BoardPage
      {...props(board([ticket('w/01', 'ready')]), { openId: 'w/01', detail, actions: { onArchive: (id, reason) => archived.push([id, reason]) } })}
    />,
  )
  act(() => host.querySelector<HTMLElement>('[data-action="archive"]')?.click())
  expect(host.querySelector('[data-confirm="archive"]')?.textContent).toContain('An agent can restore it.')
  const submit = () =>
    act(() => void host.querySelector('[data-confirm="archive"]')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  submit()
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('A reason is needed.')
  expect(archived).toEqual([])

  const input = host.querySelector<HTMLInputElement>('input[aria-label="Reason"]') as HTMLInputElement
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    set?.call(input, ' no longer needed ')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  submit()
  expect(archived).toEqual([['w/01', 'no longer needed']])
  expect(host.querySelector('[data-confirm="archive"]')).toBeNull()
})

test('the rail folds to a strip and opens again, and the controls of the drawer report their clicks', () => {
  const calls: string[] = []
  const actions = { onFoldRail: () => calls.push('fold'), onClose: () => calls.push('close'), onOpen: (id: string) => calls.push(`open ${id}`) }
  const tickets = [ticket('w/01', 'ready'), ticket('w/02', 'blocked', { blockedBy: ['w/01'] })]
  const host = mount(<BoardPage {...props(board(tickets), { openId: 'w/02', detail, actions })} />)
  act(() => host.querySelector<HTMLElement>('[data-action="fold-rail"]')?.click())
  act(() => host.querySelector<HTMLElement>('[data-action="close"]')?.click())
  act(() => host.querySelector<HTMLElement>('[data-chip="w/01"]')?.click())
  expect(calls).toEqual(['fold', 'close', 'open w/01'])

  act(() => root?.render(<BoardPage {...props(board(tickets), { openId: 'w/02', detail, actions, railFolded: true })} />))
  expect(host.querySelector('[data-rail="folded"]')).not.toBeNull()
  expect(host.querySelector('[data-rail="open"]')).toBeNull()
  act(() => host.querySelector<HTMLElement>('[data-action="unfold-rail"]')?.click())
  expect(calls.at(-1)).toBe('fold')
})

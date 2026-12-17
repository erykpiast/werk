import { expect, test } from 'bun:test'
import type { BoardView, Column, Ticket } from '@werk/wire'
import {
  BOARD_COLUMNS,
  cardCounts,
  columnsOf,
  dropOf,
  isLive,
  openBlockers,
  relations,
  runHolds,
  stateLabel,
  statusLine,
  summariseLog,
  summariseLogLine,
} from './board.ts'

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
const view = (tickets: Ticket[], fields: Partial<BoardView> = {}): BoardView => ({
  tickets,
  runs: [],
  plans: [],
  liveRuns: [],
  livePlans: [],
  obligations: [],
  decisions: [],
  pulsing: [],
  setAside: [],
  target: null,
  ...fields,
})
const run = (fields: Record<string, unknown> = {}) =>
  ({ id: 'r1', subtree: 'w', pid: 10, stamp: { commit: 'c' }, startedAt: 't', ...fields }) as BoardView['runs'][number]

test('the five columns hold the tickets in plan order, and an archived ticket keeps its column', () => {
  const board = view([ticket('w/01', 'ready'), ticket('w/02', 'done'), ticket('w/03', 'ready', { archived: { by: 'agent', reason: 'r' } })])
  expect(BOARD_COLUMNS).toEqual(['blocked', 'ready', 'building', 'merging', 'done'])
  const columns = columnsOf(board)
  expect(columns.ready.map((t) => t.id)).toEqual(['w/01', 'w/03'])
  expect(columns.done.map((t) => t.id)).toEqual(['w/02'])
  expect(columns.blocked).toEqual([])
})

test('a card counts its failed passes and its open blockers, and a blocker the board lacks stays open', () => {
  const board = view([ticket('w/01', 'done'), ticket('w/02', 'ready', { blockedBy: ['w/01', 'w/09'], spent: 2, free: 1 })])
  expect(openBlockers(board, board.tickets[1] as Ticket)).toEqual(['w/09'])
  expect(cardCounts(board, board.tickets[1] as Ticket)).toEqual({ retries: 3, blocked: 1 })
})

test('the live dot follows the pulse of the server', () => {
  const board = view([ticket('w/01', 'building'), ticket('w/02', 'building')], { pulsing: ['w/01'] })
  expect(board.tickets.map((t) => isLive(board, t))).toEqual([true, false])
})

test('the graph of a ticket lists what blocks it and what it blocks, each with its state', () => {
  const board = view([
    ticket('w/01', 'building'),
    ticket('w/02', 'blocked', { blockedBy: ['w/01', 'w/07'] }),
    ticket('w/03', 'blocked', { blockedBy: ['w/02'] }),
  ])
  expect(relations(board, board.tickets[1] as Ticket)).toEqual({
    blockedBy: [
      { id: 'w/01', state: 'building' },
      { id: 'w/07', state: 'missing' },
    ],
    blocks: [{ id: 'w/03', state: 'blocked' }],
  })
  expect(relations(board, board.tickets[0] as Ticket).blockedBy).toEqual([])
})

test('a run holds a subtree while its loop has a process and has not ended', () => {
  const ready = ticket('w/01', 'ready')
  expect(runHolds(view([ready], { runs: [run()] }), ready)?.id).toBe('r1')
  expect(runHolds(view([ready], { runs: [run({ pid: null })] }), ready)).toBeUndefined()
  expect(runHolds(view([ready], { runs: [run({ endedAt: 't' })] }), ready)).toBeUndefined()
  expect(runHolds(view([ready], { runs: [run({ subtree: 'other' })] }), ready)).toBeUndefined()
})

test('a drop reorders among ready tickets, triggers into building inside a run, and does nothing else', () => {
  const tickets = [
    ticket('w/01', 'ready'),
    ticket('w/02', 'ready'),
    ticket('w/03', 'blocked'),
    ticket('w/04', 'ready', { archived: { by: 'a', reason: 'r' } }),
  ]
  const inRun = view(tickets, { runs: [run()] })
  const noRun = view(tickets)
  const first = tickets[0] as Ticket
  expect(dropOf(noRun, first, { column: 'ready', before: 'w/02' })).toEqual({ kind: 'reorder', before: 'w/02' })
  expect(dropOf(noRun, first, { column: 'ready' })).toEqual({ kind: 'reorder' })
  expect(dropOf(noRun, first, { column: 'ready', before: 'w/01' })).toEqual({ kind: 'none' })
  expect(dropOf(noRun, first, { column: 'ready', before: 'w/03' })).toEqual({ kind: 'none' })
  expect(dropOf(noRun, first, { column: 'ready', before: 'w/04' })).toEqual({ kind: 'none' })
  expect(dropOf(inRun, first, { column: 'building' })).toEqual({ kind: 'trigger' })
  expect(dropOf(noRun, first, { column: 'building' })).toEqual({ kind: 'none' })
  expect(dropOf(inRun, first, { column: 'done' })).toEqual({ kind: 'none' })
  expect(dropOf(inRun, tickets[2] as Ticket, { column: 'ready' })).toEqual({ kind: 'none' })
  expect(dropOf(inRun, tickets[3] as Ticket, { column: 'building' })).toEqual({ kind: 'none' })
})

test('the state chip names the column and the archive', () => {
  expect(stateLabel(ticket('w/01', 'ready'))).toBe('ready')
  expect(stateLabel(ticket('w/01', 'blocked', { archived: { by: 'a', reason: 'r' } }))).toBe('blocked · archived')
})

test('a log line of an event shows its full time and a short text, and a line that is no event shows as it is', () => {
  const at = '2026-01-01T10:20:30.123Z'
  const line = (event: Record<string, unknown>) => summariseLogLine(JSON.stringify({ at, ...event }))
  expect(line({ type: 'text', text: 'hello\n  there' })).toEqual({ at, text: 'says: hello there' })
  expect(line({ type: 'tool_call', name: 'Bash', input: { command: 'ls' } }).text).toBe('calls Bash {"command":"ls"}')
  expect(line({ type: 'tool_result', text: 'boom', error: true }).text).toBe('error: boom')
  expect(line({ type: 'tool_result', text: 'fine', error: false }).text).toBe('result: fine')
  expect(line({ type: 'end', ok: true }).text).toBe('turn ended')
  expect(line({ type: 'end', ok: false, error: 'x' }).text).toBe('turn failed: x')
  expect(line({ type: 'start-failed', error: 'no bin' }).text).toBe('did not start: no bin')
  expect(line({ type: 'ask', tool: 'Edit' }).text).toBe('asks to use Edit')
  expect(line({ type: 'session_start' }).text).toBe('session start')
  expect(line({}).text).toBe('event')
  expect(summariseLogLine('plain words')).toEqual({ at: '', text: 'plain words' })
  expect(summariseLogLine('[1]')).toEqual({ at: '', text: '[1]' })
  expect(summariseLogLine(JSON.stringify({ type: 'text', text: 'x'.repeat(300) })).text).toHaveLength(160)
})

test('the log of the drawer leaves out the noise of streaming', () => {
  const raw = ['delta', 'usage', 'context', 'block_start', 'text'].map((type) => JSON.stringify({ at: 't', type, text: 'a' }))
  expect(summariseLog(raw).map((l) => l.text)).toEqual(['says: a'])
})

test('the status line says in one sentence what the ticket does and why it waits', () => {
  const live = view([ticket('w/01', 'building'), ticket('w/02', 'building')], { pulsing: ['w/01'] })
  expect(statusLine(live, live.tickets[0] as Ticket)).toBe('Building: a builder session runs now.')
  expect(statusLine(live, live.tickets[1] as Ticket)).toBe('Building: no builder session runs now.')
  const board = view([
    ticket('w/03', 'blocked', { reason: 'waits for w/01' }),
    ticket('w/04', 'blocked'),
    ticket('w/05', 'ready', { blockedBy: ['w/03'] }),
  ])
  expect(statusLine(board, board.tickets[0] as Ticket)).toBe('Blocked: waits for w/01')
  expect(statusLine(board, board.tickets[1] as Ticket)).toBe('Blocked.')
  expect(statusLine(board, board.tickets[2] as Ticket)).toBe('Ready, but a blocker is still open.')
  expect(statusLine(view([]), ticket('w/06', 'ready'))).toBe('Ready: it builds when a run starts it.')
  expect(statusLine(view([]), ticket('w/07', 'merging'))).toBe('Merging: it waits in the merge queue.')
  expect(statusLine(view([]), ticket('w/08', 'done'))).toBe('Done: it is merged.')
  expect(statusLine(view([]), ticket('w/09', 'ready', { archived: { by: 'plan', reason: 'no longer needed' } }))).toBe(
    'Archived by plan: no longer needed',
  )
})

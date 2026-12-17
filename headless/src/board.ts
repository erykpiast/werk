import type { BoardView, Column, Run, Ticket } from '@werk/wire'

/** The five columns of the board, in the order a ticket moves through them (#ui-board-columns). */
export const BOARD_COLUMNS: readonly Column[] = ['blocked', 'ready', 'building', 'merging', 'done']

/** The tickets of each column in plan order. An archived ticket keeps its column (#pipe-ticket-moves). */
export function columnsOf(view: BoardView): Record<Column, Ticket[]> {
  const columns: Record<Column, Ticket[]> = { blocked: [], ready: [], building: [], merging: [], done: [] }
  for (const ticket of view.tickets) columns[ticket.column].push(ticket)
  return columns
}

/** The blockers of a ticket that have not merged yet. A blocker the board does not hold counts as open. */
export const openBlockers = (view: BoardView, ticket: Ticket): string[] =>
  ticket.blockedBy.filter((id) => view.tickets.find((other) => other.id === id)?.column !== 'done')

/** The icons of a card's first row: how many failed passes the ticket went through, and how many of its blockers are open (#ui-board-ticket). */
export const cardCounts = (view: BoardView, ticket: Ticket): { retries: number; blocked: number } => ({
  retries: ticket.spent + ticket.free,
  blocked: openBlockers(view, ticket).length,
})

/** A ticket has the live dot only while its builder session has a start with no end and its process lives: the server says which (#pipe-builder-running). */
export const isLive = (view: BoardView, ticket: Ticket): boolean => view.pulsing.includes(ticket.id)

/** A ticket in the graph of its rail: its id and its state, or `missing` when the board holds no such ticket. */
export interface Chip {
  id: string
  state: Column | 'missing'
}

/** The tickets that block this one and the tickets that it blocks, each with its state. Both lists may be empty, and the rail then shows an empty slot (#ui-board-ticket-view). */
export function relations(view: BoardView, ticket: Ticket): { blockedBy: Chip[]; blocks: Chip[] } {
  const chip = (id: string): Chip => ({ id, state: view.tickets.find((other) => other.id === id)?.column ?? 'missing' })
  return {
    blockedBy: ticket.blockedBy.map(chip),
    blocks: view.tickets.filter((other) => other.blockedBy.includes(ticket.id)).map((other) => chip(other.id)),
  }
}

/** Whether a run holds the ticket's subtree now: the loop's process is named and the run has not ended. Whether that process lives is for the server to say. */
export function runHolds(view: BoardView, ticket: Ticket): Run | undefined {
  return view.runs.find((run) => run.pid !== null && !run.endedAt && ticket.id.startsWith(`${run.subtree}/`))
}

/** What a drop of a dragged ticket does. Only a ready ticket moves by hand: among the ready tickets it reorders, and into building inside a run it triggers. Every other drop does nothing (#ui-board-control). */
export type Drop = { kind: 'reorder'; before?: string } | { kind: 'trigger' } | { kind: 'none' }

export function dropOf(view: BoardView, dragged: Ticket, target: { column: Column; before?: string }): Drop {
  if (dragged.column !== 'ready' || dragged.archived) return { kind: 'none' }
  if (target.column === 'ready') {
    if (target.before === dragged.id) return { kind: 'none' }
    const next = target.before === undefined ? undefined : view.tickets.find((ticket) => ticket.id === target.before)
    if (target.before !== undefined && (next?.column !== 'ready' || next.archived)) return { kind: 'none' }
    return { kind: 'reorder', ...(target.before === undefined ? {} : { before: target.before }) }
  }
  if (target.column === 'building' && runHolds(view, dragged)) return { kind: 'trigger' }
  return { kind: 'none' }
}

/** The word on the state chip of a ticket: its column, and `archived` while it is archived. */
export const stateLabel = (ticket: Ticket): string => (ticket.archived ? `${ticket.column} · archived` : ticket.column)

/** One line of a session log for the drawer: its full time and a short text of the event. */
export interface LogLine {
  at: string
  text: string
}

const SHORT = 160
const clip = (text: string) => {
  const one = text.replace(/\s+/g, ' ').trim()
  return one.length > SHORT ? `${one.slice(0, SHORT - 1)}…` : one
}

/** A raw line of a session log, summarised as one line. A line that is not an event of the log is shown as it is, with no time. */
export function summariseLogLine(raw: string): LogLine {
  let event: Record<string, unknown>
  try {
    const parsed = JSON.parse(raw) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { at: '', text: clip(raw) }
    event = parsed as Record<string, unknown>
  } catch {
    return { at: '', text: clip(raw) }
  }
  const at = typeof event.at === 'string' ? event.at : ''
  const type = typeof event.type === 'string' ? event.type : 'event'
  const text = (value: unknown) => (typeof value === 'string' ? value : '')
  switch (type) {
    case 'text':
      return { at, text: clip(`says: ${text(event.text)}`) }
    case 'tool_call':
      return { at, text: clip(`calls ${text(event.name)} ${JSON.stringify(event.input ?? '')}`) }
    case 'tool_result':
      return { at, text: clip(`${event.error === true ? 'error' : 'result'}: ${text(event.text)}`) }
    case 'end':
      return { at, text: event.ok === true ? 'turn ended' : clip(`turn failed: ${text(event.error)}`) }
    case 'start-failed':
      return { at, text: clip(`did not start: ${text(event.error)}`) }
    case 'ask':
      return { at, text: clip(`asks to use ${text(event.tool)}`) }
    default:
      return { at, text: clip(type.replace(/_/g, ' ')) }
  }
}

const QUIET = new Set(['delta', 'usage', 'context', 'block_start'])

/** The log of the drawer: one summarised line per stream event. The noise of streaming (pieces of text, token counts, the start of a block) is not an event worth a line. */
export const summariseLog = (raw: string[]): LogLine[] =>
  raw.filter((line) => !QUIET.has(/"type":\s*"([a-z_-]+)"/.exec(line)?.[1] ?? '')).map(summariseLogLine)

/** The status line of a ticket: one sentence on what it is doing, and why it waits (#ui-board-status). */
export function statusLine(view: BoardView, ticket: Ticket): string {
  if (ticket.archived) return `Archived by ${ticket.archived.by}: ${ticket.archived.reason}`
  switch (ticket.column) {
    case 'blocked':
      return ticket.reason === '' ? 'Blocked.' : `Blocked: ${ticket.reason}`
    case 'ready':
      return openBlockers(view, ticket).length > 0 ? 'Ready, but a blocker is still open.' : 'Ready: it builds when a run starts it.'
    case 'building':
      return isLive(view, ticket) ? 'Building: a builder session runs now.' : 'Building: no builder session runs now.'
    case 'merging':
      return 'Merging: it waits in the merge queue.'
    case 'done':
      return 'Done: it is merged.'
  }
}

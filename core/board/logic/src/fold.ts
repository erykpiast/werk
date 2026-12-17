import type { BoardEvent } from './events.ts'
import { canArchive, moveAllowed } from './moves.ts'
import { type BoardState, type BoardView, COLUMNS, type Column, MAKERS, type Maker, type Ticket } from './state.ts'

export const TICKET_ID = /^[^/\s]+\/\d+$/

export function emptyBoard(): BoardState {
  return { tickets: new Map(), order: [], setAside: [], passedOver: 0 }
}

const KNOWN = new Set(['board:planned', 'board:moved', 'board:archived', 'board:restored', 'board:target-set'])
export const isBoardType = (type: string) => KNOWN.has(type)

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const isColumn = (value: unknown): value is Column => (COLUMNS as readonly unknown[]).includes(value)
const isMaker = (value: unknown): value is Maker => (MAKERS as readonly unknown[]).includes(value)

const isVersions = (value: unknown): value is Record<string, number> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every((version) => Number.isInteger(version) && (version as number) >= 0)

const openBlockers = (state: BoardState, blockedBy: string[]) => blockedBy.filter((id) => state.tickets.get(id)?.column !== 'done')

function existing(state: BoardState, event: BoardEvent): Ticket | string {
  if (!isText(event.id)) return 'the event names no ticket'
  return state.tickets.get(event.id) ?? `no ticket ${event.id} on the board`
}

/**
 * The reason a board event is refused, or undefined when the board can take it. A write runs this before it appends,
 * and the fold runs it again on every line, so the two never disagree.
 */
export function refusal(state: BoardState, event: BoardEvent): string | undefined {
  switch (event.type) {
    case 'board:planned': {
      if (typeof event.id !== 'string' || !TICKET_ID.test(event.id)) return 'a ticket id is <subtree-id>/NN'
      if (!isText(event.title)) return 'a planned ticket needs a title'
      if (!Array.isArray(event.blockedBy) || !event.blockedBy.every((id) => typeof id === 'string')) return 'blockedBy is a list of ticket ids'
      if (event.touches !== undefined && !(Array.isArray(event.touches) && event.touches.every((name) => typeof name === 'string')))
        return 'touches is a list of module names'
      if (event.cites !== undefined && !isVersions(event.cites)) return 'cites maps each card id to a version number'
      const old = state.tickets.get(event.id)
      if (old && old.column !== 'ready' && old.column !== 'blocked')
        return `${event.id} is in ${old.column}: a replan changes only a ready or blocked ticket`
      return undefined
    }
    case 'board:moved': {
      const ticket = existing(state, event)
      if (typeof ticket === 'string') return ticket
      if (!isColumn(event.to)) return 'the move names no column'
      if (!isMaker(event.maker)) return 'the move names no maker'
      if (ticket.archived) return `${ticket.id} is archived: restore it before it moves`
      if (!moveAllowed(ticket.column, event.to, event.maker)) {
        return ticket.column === 'done'
          ? `${ticket.id} is done: a done ticket never moves`
          : `no move from ${ticket.column} to ${event.to} for ${event.maker}`
      }
      if (event.maker === 'agent' && !isText(event.reason)) return 'a move by an agent needs a reason that is not empty'
      return undefined
    }
    case 'board:archived': {
      const ticket = existing(state, event)
      if (typeof ticket === 'string') return ticket
      if (ticket.archived) return `${ticket.id} is archived already`
      if (!canArchive(ticket.column)) return `${ticket.id} is in ${ticket.column}: only a ready, blocked or building ticket can be archived`
      if (!isText(event.reason)) return 'an archive needs a reason that is not empty'
      return undefined
    }
    case 'board:restored': {
      const ticket = existing(state, event)
      if (typeof ticket === 'string') return ticket
      if (!ticket.archived) return `${ticket.id} is not archived`
      if (!isText(event.reason)) return 'a restore needs a reason that is not empty'
      return undefined
    }
    case 'board:target-set':
      return isText(event.path) ? undefined : 'a target needs a path'
    default:
      return `no rule for ${event.type}`
  }
}

/** Applies an event that `refusal` accepted. */
function apply(state: BoardState, event: BoardEvent): void {
  const id = event.id as string
  switch (event.type) {
    case 'board:planned': {
      const blockedBy = event.blockedBy as string[]
      const touches = (event.touches as string[] | undefined) ?? []
      const cites = (event.cites as Record<string, number> | undefined) ?? {}
      const old = state.tickets.get(id)
      if (old) {
        old.title = event.title as string
        old.blockedBy = blockedBy
        old.touches = touches
        old.cites = cites
        return
      }
      const open = openBlockers(state, blockedBy)
      // A failed set check that names the ticket starts it in blocked, with the check as the reason (#plan-ticket-checks).
      const held = isText(event.blockedReason)
      state.tickets.set(id, {
        id,
        title: event.title as string,
        blockedBy,
        touches,
        cites,
        column: open.length > 0 || held ? 'blocked' : 'ready',
        reason: held ? (event.blockedReason as string) : open.length > 0 ? `waits for ${open.join(', ')}` : '',
      })
      state.order.push(id)
      return
    }
    case 'board:moved': {
      const ticket = state.tickets.get(id) as Ticket
      ticket.column = event.to as Column
      ticket.reason = typeof event.reason === 'string' ? event.reason : ''
      return
    }
    case 'board:archived':
      ;(state.tickets.get(id) as Ticket).archived = { by: event.actor, reason: event.reason as string }
      return
    case 'board:restored':
      delete (state.tickets.get(id) as Ticket).archived
      return
    case 'board:target-set':
      state.target = event.path as string
  }
}

/** Folds the whole board log. A line of an unknown type is counted and passed over; a known line that is refused is set aside and named. */
export function foldBoard(events: Iterable<BoardEvent>): BoardState {
  const state = emptyBoard()
  let line = 0
  for (const event of events) {
    line++
    if (!isBoardType(event.type)) {
      state.passedOver++
      continue
    }
    const why = refusal(state, event)
    if (why) state.setAside.push({ line, type: event.type, ...(typeof event.id === 'string' ? { id: event.id } : {}), why })
    else apply(state, event)
  }
  return state
}

export function boardView(state: BoardState): BoardView {
  return {
    tickets: state.order.map((id) => state.tickets.get(id) as Ticket),
    setAside: state.setAside,
    target: state.target ?? null,
  }
}

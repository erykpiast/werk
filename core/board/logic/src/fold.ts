import type { BoardEvent } from './events.ts'
import { recordHistory } from './history.ts'
import { applyLoop, isLoopType, loopRefusal } from './loop.ts'
import { applyPlan, isPlanType, planRefusal } from './plan.ts'
import { canArchive, moveAllowed } from './moves.ts'
import { type BoardState, type BoardView, COLUMNS, type Column, type LogSeen, MAKERS, type Maker, RETRY_CAP, type Ticket } from './state.ts'

export const TICKET_ID = /^[^/\s]+\/\d+$/

export function emptyBoard(): BoardState {
  return {
    tickets: new Map(),
    history: new Map(),
    obligations: new Map(),
    decisions: [],
    order: [],
    runs: new Map(),
    plans: new Map(),
    setAside: [],
    passedOver: 0,
  }
}

const KNOWN = new Set([
  'board:planned',
  'board:moved',
  'board:archived',
  'board:restored',
  'board:reordered',
  'board:target-set',
  'board:marked',
  'board:cards-rechecked',
])
export const isBoardType = (type: string) => KNOWN.has(type) || isLoopType(type) || isPlanType(type)

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const isColumn = (value: unknown): value is Column => (COLUMNS as readonly unknown[]).includes(value)
const isMaker = (value: unknown): value is Maker => (MAKERS as readonly unknown[]).includes(value)

const isVersions = (value: unknown): value is Record<string, number> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every((version) => Number.isInteger(version) && (version as number) >= 0)

const isChanges = (value: unknown): value is { card: string; kinds: string[] }[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every(
    (change) => typeof change === 'object' && change !== null && isText(change.card) && Array.isArray(change.kinds) && change.kinds.every(isText),
  )
const isLogSeen = (value: unknown): value is LogSeen =>
  typeof value === 'object' &&
  value !== null &&
  isText((value as LogSeen).path) &&
  Number.isInteger((value as LogSeen).events) &&
  (value as LogSeen).events >= 0 &&
  Number.isInteger((value as LogSeen).cards) &&
  (value as LogSeen).cards >= 0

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
      if (event.plan !== undefined && !isText(event.plan)) return 'the plan of a ticket is a plan id'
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
      if (event.to === 'building' && openBlockers(state, ticket.blockedBy).length > 0)
        return `${ticket.id} waits for ${openBlockers(state, ticket.blockedBy).join(', ')}: a ticket with an open blocker does not build`
      if (event.branch !== undefined && !isText(event.branch)) return 'the branch is a name'
      if (event.to === 'ready' && ticket.marked)
        return `${ticket.id} is blocked by a changed cited card: only a place of its subtree that records the new versions clears the mark`
      return undefined
    }
    case 'board:marked': {
      const ticket = existing(state, event)
      if (typeof ticket === 'string') return ticket
      if (ticket.archived) return `${ticket.id} is archived: restore it before it is marked`
      if (ticket.column !== 'ready' && ticket.column !== 'blocked')
        return `${ticket.id} is in ${ticket.column}: only a ready or blocked ticket is marked`
      if (!isText(event.reason)) return 'a mark needs a reason that names each changed card'
      if (!isChanges(event.changes)) return 'a mark lists each changed card with the kinds of change'
      if (!isLogSeen(event.log)) return 'a mark names the decision log it read, with its number of events and its number of cards'
      return undefined
    }
    case 'board:cards-rechecked':
      if (!isText(event.subtree)) return 'a re-run check names its subtree'
      if (!Array.isArray(event.missing) || !event.missing.every(isText)) return 'a re-run check lists the cards that no ticket cites'
      return undefined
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
    case 'board:reordered': {
      const ticket = existing(state, event)
      if (typeof ticket === 'string') return ticket
      if (ticket.archived || ticket.column !== 'ready')
        return `${ticket.id} is in ${ticket.archived ? 'the archive' : ticket.column}: only a ready ticket is reordered`
      if (event.before === undefined) return undefined
      if (!isText(event.before)) return 'the ticket to go before is a ticket id'
      if (event.before === ticket.id) return `${ticket.id} cannot go before itself`
      const other = state.tickets.get(event.before)
      if (!other) return `no ticket ${event.before} on the board`
      return other.archived || other.column !== 'ready' ? `${other.id} is not a ready ticket: a ticket goes only among the ready tickets` : undefined
    }
    case 'board:target-set':
      return isText(event.path) ? undefined : 'a target needs a path'
    default:
      if (isPlanType(event.type)) return planRefusal(state, event)
      return isLoopType(event.type) ? loopRefusal(state, event) : `no rule for ${event.type}`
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
        if (isText(event.plan)) old.plan = event.plan
        // A place that records the new versions clears the mark (#plan-ticket-watch).
        if (old.marked) {
          delete old.marked
          old.reason = 'replanned against the new versions of the cited cards'
        }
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
        builds: 0,
        passes: 0,
        cost: 0,
        spent: 0,
        free: 0,
        cap: RETRY_CAP,
        fingerprints: [],
        repeat: 0,
        masked: [],
        rulings: [],
        waived: [],
        blocks: 0,
        advice: [],
        column: open.length > 0 || held ? 'blocked' : 'ready',
        reason: held ? (event.blockedReason as string) : open.length > 0 ? `waits for ${open.join(', ')}` : '',
        ...(isText(event.plan) ? { plan: event.plan } : {}),
      })
      state.order.push(id)
      return
    }
    case 'board:moved': {
      const ticket = state.tickets.get(id) as Ticket
      // A person or an agent who frees a stuck ticket gives it a new budget (#build-retry-cap).
      if (event.maker === 'agent' && ticket.column === 'blocked' && ticket.reason.startsWith('stuck')) {
        ticket.spent = 0
        ticket.fingerprints = []
        ticket.repeat = 0
      }
      ticket.column = event.to as Column
      ticket.reason = typeof event.reason === 'string' ? event.reason : ''
      if (isText(event.branch)) ticket.branch = event.branch
      return
    }
    case 'board:marked': {
      const ticket = state.tickets.get(id) as Ticket
      ticket.column = 'blocked'
      ticket.reason = event.reason as string
      ticket.marked = { changes: event.changes as { card: string; kinds: string[] }[], log: event.log as LogSeen }
      return
    }
    case 'board:cards-rechecked':
      // A report only: it blocks no ticket.
      return
    case 'board:archived':
      ;(state.tickets.get(id) as Ticket).archived = { by: event.actor, reason: event.reason as string }
      return
    case 'board:restored':
      delete (state.tickets.get(id) as Ticket).archived
      return
    case 'board:reordered': {
      state.order.splice(state.order.indexOf(id), 1)
      const at = typeof event.before === 'string' ? state.order.indexOf(event.before) : -1
      if (at === -1) state.order.push(id)
      else state.order.splice(at, 0, id)
      return
    }
    case 'board:target-set':
      state.target = event.path as string
      return
    default:
      if (isPlanType(event.type)) applyPlan(state, event)
      else applyLoop(state, event)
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
    else {
      apply(state, event)
      recordHistory(state, event)
    }
  }
  return state
}

/**
 * The folded board as plain JSON. A building ticket pulses only while its builder session has a start and no end and its process lives:
 * whether the process lives is a fact of the machine, so the caller passes the check (#pipe-builder-running).
 */
export function boardView(state: BoardState, alive: (pid: number) => boolean = () => false): BoardView {
  const runs = [...state.runs.values()]
  const plans = [...state.plans.values()]
  const tickets = state.order.map((id) => state.tickets.get(id) as Ticket)
  return {
    tickets,
    runs,
    plans,
    liveRuns: runs.filter((run) => !run.endedAt && run.pid !== null && alive(run.pid)).map((run) => run.id),
    livePlans: plans.filter((plan) => !plan.endedAt && plan.pid !== null && alive(plan.pid)).map((plan) => plan.id),
    obligations: [...state.obligations.values()],
    decisions: state.decisions,
    pulsing: tickets
      .filter((ticket) => ticket.column === 'building' && ticket.session !== undefined && alive(ticket.session.pid))
      .map((ticket) => ticket.id),
    setAside: state.setAside,
    target: state.target ?? null,
  }
}

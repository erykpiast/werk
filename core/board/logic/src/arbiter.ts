import type { BoardEvent } from './events.ts'
import {
  ARBITER_CAUSES,
  type ArbiterCause,
  type BoardState,
  CHECK_CAUSES,
  type DisputedLine,
  NAMEABLE_CAUSES,
  type NamedCause,
  type Ruling,
  type Ticket,
} from './state.ts'

/** The events of the cause a builder names, of the arbiter's starts, rulings and blocks, and of the advice the grader gives (#build-arbiter, #build-dispute). */
export const ARBITER_TYPES = ['board:cause-named', 'board:arbiter-started', 'board:ruled', 'board:arbiter-blocked', 'board:advised'] as const

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0
const isLines = (value: unknown): value is DisputedLine[] =>
  Array.isArray(value) && value.every((line) => typeof line === 'object' && line !== null && isText(line.item) && isText(line.reason))
const isRulings = (value: unknown): value is Ruling[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((r) => typeof r === 'object' && r !== null && isText(r.item) && (r.ruling === 'waived' || r.ruling === 'upheld') && isText(r.reason))

function buildingTicket(state: BoardState, event: BoardEvent): Ticket | string {
  if (!isText(event.id)) return 'the event names no ticket'
  const ticket = state.tickets.get(event.id)
  if (!ticket) return `no ticket ${event.id} on the board`
  return ticket.column === 'building' ? ticket : `${ticket.id} is in ${ticket.column}: only a building ticket has a build`
}

/** The reason an event of the arbiter feature is refused, or undefined when the board can take it. */
export function arbiterRefusal(state: BoardState, event: BoardEvent): string | undefined {
  const ticket = buildingTicket(state, event)
  if (typeof ticket === 'string') return ticket
  switch (event.type) {
    case 'board:cause-named': {
      const cause = String(event.cause)
      if ((CHECK_CAUSES as readonly string[]).includes(cause))
        return `a builder never names ${cause}: the check run sets check infrastructure and flaky. Name one of ${NAMEABLE_CAUSES.join(', ')}`
      if (!(NAMEABLE_CAUSES as readonly string[]).includes(cause))
        return `${cause} is not a cause a builder names: name one of ${NAMEABLE_CAUSES.join(', ')}`
      if (!isText(event.reason)) return "a cause record needs the builder's reason"
      if (cause === 'spec-gap' && !isText(event.question))
        return 'a spec gap names the question that no cited card answers, in one sentence (--question)'
      if (cause !== 'spec-gap' && event.question !== undefined) return 'only a spec gap carries a question'
      if (cause === 'false-finding') {
        if (!isLines(event.lines) || event.lines.length === 0)
          return 'a false finding names each grader line it disputes, with a reason for each (--line "<line> — <reason>")'
        const failed = new Set((ticket.lastGrade?.lines ?? []).filter((line) => !line.passed).map((line) => line.item))
        const unknown = event.lines.find((line) => !failed.has(line.item))
        if (unknown)
          return `${unknown.item} is not a failed line of the last grade: name a line from the failure (${[...failed].join(', ') || 'the last grade failed no line'})`
      } else if (event.lines !== undefined) return 'only a false finding names grader lines'
      return undefined
    }
    case 'board:arbiter-started':
      if (!isText(event.run) || !state.runs.has(event.run)) return 'an arbiter start names its run'
      return (ARBITER_CAUSES as readonly unknown[]).includes(event.cause) ? undefined : 'an arbiter starts for a gap or for a dispute'
    case 'board:ruled': {
      if (!isRulings(event.rulings)) return 'a ruling lists each line with waived or upheld and the reason'
      const seen = new Set(ticket.rulings.map((r) => r.item))
      const again = event.rulings.find((r) => seen.has(r.item))
      return again ? `${again.item} is ruled already: a dispute is settled once` : undefined
    }
    case 'board:arbiter-blocked':
      return isText(event.question) && isText(event.why) ? undefined : 'a block names the question and why no option can be ranked'
    case 'board:advised':
      return isCount(event.pass) && isText(event.gap) ? undefined : 'advice names its pass and the choice no card or decision gives'
    default:
      return `no rule for ${event.type}`
  }
}

/** Applies an event of the arbiter feature that `arbiterRefusal` accepted. */
export function applyArbiter(state: BoardState, event: BoardEvent): void {
  const ticket = state.tickets.get(event.id as string) as Ticket
  switch (event.type) {
    case 'board:cause-named':
      ticket.named = {
        cause: event.cause as NamedCause,
        reason: event.reason as string,
        ...(isText(event.question) ? { question: event.question } : {}),
        ...(isLines(event.lines) ? { lines: event.lines } : {}),
        passes: ticket.passes,
      }
      return
    case 'board:arbiter-started': {
      const run = state.runs.get(event.run as string)
      if (run) run.arbiter[event.cause as ArbiterCause]++
      return
    }
    case 'board:ruled':
      for (const r of event.rulings as Ruling[]) {
        ticket.rulings.push({ item: r.item, ruling: r.ruling, reason: r.reason })
        if (r.ruling === 'waived' && !ticket.waived.includes(r.item)) ticket.waived.push(r.item)
      }
      return
    case 'board:arbiter-blocked':
      ticket.question = event.question as string
      ticket.blocks++
      return
    case 'board:advised':
      ticket.advice.push({ pass: event.pass as number, gap: event.gap as string })
      return
  }
}

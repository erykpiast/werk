import type { BoardView, Plan, Run, Ticket } from '@werk/wire'

/** The states of a plan card (#ui-board-plan). */
export type PlanState = 'creating' | 'building' | 'final-check' | 'done' | 'stopped'

/** What a plan card shows: its state, the running step or the ticket count, the gate, and why it stopped. */
export interface PlanCard {
  plan: Plan
  state: PlanState
  /** One line: the step that runs, or the count of tickets. */
  detail: string
  /** Why a stopped plan stopped. */
  reason: string | null
  /** The plan's tickets that are not archived, and how many are done. */
  tickets: Ticket[]
  done: number
  /** The latest run of the plan's subtree that began after the plan did. */
  run: Run | undefined
  /** Whether a process of the plan or its run works now. Only a live card offers a stop (#ui-board-stop-confirm). */
  live: boolean
  /** G2 of the run, when it has one. */
  gate: 'open' | 'approved' | null
}

/** The step names that the card says, one for each step of the log. */
const STEP_TEXT = { 'spec writer': 'writing the spec', 'ticket writer': 'writing the tickets', placing: 'placing the tickets' } as const

const ticketsOf = (view: BoardView, subtree: string) => view.tickets.filter((ticket) => ticket.id.startsWith(`${subtree}/`) && !ticket.archived)

/**
 * The card of one plan, from the folded board. The card is creating while the plan's process places the tickets, building while a ticket is not done, in its final check
 * while every ticket is done or archived and the run still works, done only when the run has ended, and stopped with the reason when the plan ended early or its process
 * is gone with no end (#ui-board-plan, #ui-board-plan-events).
 */
export function planCard(view: BoardView, plan: Plan): PlanCard {
  const runs = view.runs.filter((run) => run.subtree === plan.subtree && run.startedAt >= plan.startedAt)
  const run = runs.at(-1)
  const tickets = ticketsOf(view, plan.subtree)
  const done = tickets.filter((ticket) => ticket.column === 'done').length
  const live = view.livePlans.includes(plan.id) || (run !== undefined && view.liveRuns.includes(run.id))
  const gate = run?.gate ?? null
  const base = { plan, tickets, done, run, live, gate }
  const count = `${done} of ${tickets.length} ${tickets.length === 1 ? 'ticket' : 'tickets'} done`

  if (live) {
    if (run === undefined || tickets.length === 0) {
      return { ...base, state: 'creating', detail: plan.step ? STEP_TEXT[plan.step] : 'starting', reason: null }
    }
    if (done === tickets.length) return { ...base, state: 'final-check', detail: `${count}, the final held-out run works`, reason: null }
    return { ...base, state: 'building', detail: count, reason: null }
  }
  // A run that ended after the plan started ends the plan: a resume of a stopped plan can end it too.
  if (run?.endedAt && (!plan.endedAt || run.endedAt >= plan.endedAt)) return { ...base, state: 'done', detail: count, reason: null }
  if (plan.endedAt) {
    if (plan.result === 'ok') return { ...base, state: 'done', detail: count, reason: null }
    return { ...base, state: 'stopped', detail: tickets.length > 0 ? count : 'no ticket was placed', reason: plan.reason ?? null }
  }
  return { ...base, state: 'stopped', detail: tickets.length > 0 ? count : 'no ticket was placed', reason: 'its process is gone and wrote no end' }
}

/** The plan cards of the board, in the order of the plans' first start. */
export const planCards = (view: BoardView): PlanCard[] => view.plans.map((plan) => planCard(view, plan))

/** A card shows a stop while its plan creates, builds or runs its final check (#ui-board-stop-confirm). */
export const canStop = (card: PlanCard): boolean => card.live && card.state !== 'done' && card.state !== 'stopped'

/** The plan card that a ticket links to: the card of the plan that placed it, or of its subtree's plan, when the board has one (#ui-board-plan). */
export function planOfTicket(view: BoardView, ticket: Ticket): Plan | undefined {
  const subtree = ticket.id.slice(0, ticket.id.lastIndexOf('/'))
  return view.plans.find((plan) => plan.id === ticket.plan) ?? view.plans.find((plan) => plan.subtree === subtree)
}

const HASH = '#plan-'
/** The address of a plan card: the board with the card's drawer open. */
export const planAddress = (view: string, plan: string): string => `/${view}#${plan}`
/** The plan that an address hash names, or undefined. A plan id starts with `plan-`. */
export const planOfHash = (hash: string): string | undefined => (hash.startsWith(HASH) ? hash.slice(1) : undefined)

/** The word on a plan card's gate line, and the operation that passes the gate (#ui-board-plan). */
export function gateLine(card: PlanCard): string | null {
  if (card.run === undefined || card.gate === null) return null
  return card.gate === 'approved'
    ? `G2 is approved${card.run.approvedBy ? ` by ${card.run.approvedBy}` : ''}`
    : `G2 is open: pass it with the gate approve operation on run ${card.run.id}`
}

/** One line of a plan's log for the drawer: its time and what happened (#ui-board-plan). */
export interface PlanLogLine {
  at: string
  text: string
}

/** The plan's own events as lines, oldest first: its start, each step it reached, and its end. */
export function planLog(plan: Plan): PlanLogLine[] {
  return [
    {
      at: plan.startedAt,
      text: `started on commit ${plan.stamp.commit.slice(0, 8)}${plan.stamp.changes ? ` with changes ${plan.stamp.changes}` : ''}`,
    },
    ...plan.steps.map((entry) => ({ at: entry.at, text: `step: ${STEP_TEXT[entry.step]}` })),
    ...(plan.endedAt ? [{ at: plan.endedAt, text: `ended ${plan.result}: ${plan.reason ?? ''}` }] : []),
  ]
}

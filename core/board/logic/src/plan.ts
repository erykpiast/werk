import type { BoardEvent } from './events.ts'
import { type BoardState, PLAN_RESULTS, PLAN_STEPS, type Plan, type PlanResult, type PlanStep } from './state.ts'

/** The events of a plan: its start, each step it reaches and its end (#ui-board-plan-events). */
export const PLAN_TYPES = ['board:plan-started', 'board:plan-step', 'board:plan-ended'] as const
export const isPlanType = (type: string) => (PLAN_TYPES as readonly string[]).includes(type)

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0

/** The id of a subtree's plan. A second plan of the same subtree reuses it, so the plan card and the drawer show the latest plan (#ui-board-plan-id). */
export const planIdFor = (subtree: string): string => `plan-${subtree}`

function openPlan(state: BoardState, event: BoardEvent): Plan | string {
  if (!isText(event.plan)) return 'the event names no plan'
  const plan = state.plans.get(event.plan)
  if (!plan) return `no plan ${event.plan} has a start: a step or an end follows a start`
  return plan.endedAt ? `plan ${plan.id} ended already` : plan
}

/** The reason a plan event is refused, or undefined when the board can take it. A step or an end for a plan with no start, or one that ended already, is refused. */
export function planRefusal(state: BoardState, event: BoardEvent): string | undefined {
  switch (event.type) {
    case 'board:plan-started':
      if (!isText(event.plan)) return 'a plan needs an id'
      if (!isText(event.subtree)) return 'a plan needs the subtree it plans'
      if (!isCount(event.pid)) return 'a plan names the process that holds it'
      if (!isText(event.commit)) return 'a plan names the commit of the pipeline code that runs it'
      if (event.changes !== undefined && !isText(event.changes)) return 'the hash of the changes is text'
      return undefined
    case 'board:plan-step': {
      const plan = openPlan(state, event)
      if (typeof plan === 'string') return plan
      return (PLAN_STEPS as readonly unknown[]).includes(event.step) ? undefined : `a plan step is ${PLAN_STEPS.join(', ')}`
    }
    case 'board:plan-ended': {
      const plan = openPlan(state, event)
      if (typeof plan === 'string') return plan
      if (!(PLAN_RESULTS as readonly unknown[]).includes(event.result)) return `a plan ends ${PLAN_RESULTS.join(', ')}`
      return isText(event.reason) ? undefined : 'the end of a plan gives its reason'
    }
    default:
      return `no rule for ${event.type}`
  }
}

/** Applies a plan event that `planRefusal` accepted. */
export function applyPlan(state: BoardState, event: BoardEvent): void {
  const id = event.plan as string
  switch (event.type) {
    case 'board:plan-started':
      // A second plan of the subtree takes the card of the first, so the card shows the latest plan.
      state.plans.set(id, {
        id,
        subtree: event.subtree as string,
        pid: event.pid as number,
        stamp: { commit: event.commit as string, ...(isText(event.changes) ? { changes: event.changes } : {}) },
        startedAt: event.at,
        steps: [],
      })
      return
    case 'board:plan-step':
      {
        const plan = state.plans.get(id) as Plan
        plan.step = event.step as PlanStep
        plan.steps.push({ step: plan.step, at: event.at })
      }
      return
    case 'board:plan-ended': {
      const plan = state.plans.get(id) as Plan
      plan.pid = null
      plan.endedAt = event.at
      plan.result = event.result as PlanResult
      plan.reason = event.reason as string
      return
    }
  }
}

/** A run or a plan whose process lives and that holds a subtree. */
export interface Blocking {
  kind: 'run' | 'plan'
  /** The run id, or the plan id. */
  id: string
  subtree: string
  pid: number
  /** The plan card that shows it. */
  plan: string
}

/**
 * The run or plan in progress on a subtree or on an ancestor, or undefined. `chain` is the subtree and then its ancestors. A run or a plan is in progress while its
 * process lives, and a run on a descendant is not covered (#build-run-guard). Whether a process lives is a fact of the machine, so the caller passes the check.
 */
export function blockingRun(state: BoardState, chain: string[], alive: (pid: number) => boolean): Blocking | undefined {
  for (const run of state.runs.values()) {
    if (run.endedAt || run.pid === null || !chain.includes(run.subtree) || !alive(run.pid)) continue
    return { kind: 'run', id: run.id, subtree: run.subtree, pid: run.pid, plan: run.plan ?? planIdFor(run.subtree) }
  }
  for (const plan of state.plans.values()) {
    if (plan.endedAt || plan.pid === null || !chain.includes(plan.subtree) || !alive(plan.pid)) continue
    return { kind: 'plan', id: plan.id, subtree: plan.subtree, pid: plan.pid, plan: plan.id }
  }
  return undefined
}

/** A subtree has unfinished work when one of its tickets is ready, blocked, building or merging, whether its run is alive or stopped (#build-run-restart). */
export function hasUnfinished(state: BoardState, subtree: string): boolean {
  return [...state.tickets.values()].some(
    (ticket) => ticket.id.startsWith(`${subtree}/`) && ticket.archived === undefined && ticket.column !== 'done',
  )
}

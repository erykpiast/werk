import { applyArbiter, ARBITER_TYPES, arbiterRefusal } from './arbiter.ts'
import { applyDecision, DECISION_TYPES, decisionRefusal } from './decisions.ts'
import type { BoardEvent } from './events.ts'
import { COUNTED_CLASSES, type BoardState, type GradeLine, type HeldLine, type Masked, REPEAT_STOP, type Run, type Ticket } from './state.ts'

/** The events that the merge loop and its builder loops write: a run, a build, a pass, a builder session and the gate of a run (#pipe-board-log). */
export const LOOP_TYPES = [
  'board:run-started',
  'board:run-stopped',
  'board:run-ended',
  'board:gate-approved',
  'board:cards-proposed',
  'board:build-started',
  'board:build-died',
  'board:run-waiting',
  'board:pass-ended',
  'board:graded',
  'board:held-out',
  'board:held-final',
  'board:session-started',
  'board:session-ended',
  'board:main-checked',
  'board:over-budget',
  'board:budget-spent',
  ...DECISION_TYPES,
  ...ARBITER_TYPES,
] as const

export const isLoopType = (type: string) => (LOOP_TYPES as readonly string[]).includes(type)

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const isLines = (value: unknown): value is GradeLine[] =>
  Array.isArray(value) &&
  value.every(
    (line) =>
      typeof line === 'object' &&
      line !== null &&
      isText(line.item) &&
      Number.isInteger(line.score) &&
      line.score >= 1 &&
      line.score <= 5 &&
      typeof line.gap === 'string' &&
      typeof line.decision === 'boolean' &&
      typeof line.regression === 'boolean' &&
      typeof line.passed === 'boolean',
  )
const HELD_RESULTS = ['green', 'red', 'left', 'not-run']
const isHeld = (value: unknown): value is HeldLine[] =>
  Array.isArray(value) &&
  value.every(
    (line) =>
      typeof line === 'object' &&
      line !== null &&
      isText(line.step) &&
      isText(line.text) &&
      HELD_RESULTS.includes(line.result) &&
      typeof line.note === 'string',
  )
const isNames = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText)
const isMasked = (value: unknown): value is Masked[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'object' && entry !== null && isText(entry.check) && isNames(entry.tests))
const isDollars = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0

/** The person's actor id, as the identity port names it. A gate is passed by the person only (#agents-cli-gate). */
export const isPersonActor = (actor: string) => actor.startsWith('person:')

function runOf(state: BoardState, event: BoardEvent): Run | string {
  if (!isText(event.run)) return 'the event names no run'
  return state.runs.get(event.run) ?? `no run ${event.run} on the board`
}

function buildingTicket(state: BoardState, event: BoardEvent): Ticket | string {
  if (!isText(event.id)) return 'the event names no ticket'
  const ticket = state.tickets.get(event.id)
  if (!ticket) return `no ticket ${event.id} on the board`
  return ticket.column === 'building' ? ticket : `${ticket.id} is in ${ticket.column}: only a building ticket has a build`
}

/** The reason a loop event is refused, or undefined when the board can take it. */
export function loopRefusal(state: BoardState, event: BoardEvent): string | undefined {
  switch (event.type) {
    case 'board:run-started': {
      if (!isText(event.run)) return 'a run needs an id'
      if (!isText(event.subtree)) return 'a run needs the subtree it builds'
      if (!isCount(event.pid)) return 'a run names the process of its loop'
      if (!isText(event.commit)) return 'a run names the commit of the pipeline code that runs it'
      if (event.changes !== undefined && !isText(event.changes)) return 'the hash of the changes is text'
      if (event.budget !== undefined && !isDollars(event.budget)) return 'the budget of a run is dollars above zero'
      if (event.plan !== undefined && !isText(event.plan)) return 'the plan of a run is a plan id'
      const old = state.runs.get(event.run)
      if (old && old.subtree !== event.subtree) return `run ${event.run} builds ${old.subtree}, not ${event.subtree}`
      if (old?.endedAt) return `run ${event.run} ended already`
      return undefined
    }
    case 'board:run-stopped': {
      const run = runOf(state, event)
      if (typeof run === 'string') return run
      if (run.endedAt) return `run ${run.id} ended already`
      return isText(event.reason) ? undefined : 'a stop needs its reason'
    }
    case 'board:run-ended': {
      const run = runOf(state, event)
      if (typeof run === 'string') return run
      if (run.endedAt) return `run ${run.id} ended already`
      return isText(event.digest) ? undefined : 'the end of a run holds its digest'
    }
    case 'board:gate-approved': {
      const run = runOf(state, event)
      if (typeof run === 'string') return run
      if (!isPersonActor(event.actor)) return 'only the person approves a gate: the call must name the person as the actor'
      if (run.gate !== 'open')
        return run.gate === 'approved' ? `G2 of run ${run.id} is approved already` : `G2 of run ${run.id} is not open: the run has not ended`
      return undefined
    }
    case 'board:cards-proposed': {
      const run = runOf(state, event)
      if (typeof run === 'string') return run
      if (run.endedAt) return `run ${run.id} ended already`
      if (run.proposed) return `the decisions of run ${run.id} became proposed cards already`
      return isNames(event.cards) ? undefined : 'the proposed cards are a list of card ids'
    }
    case 'board:build-started': {
      const ticket = buildingTicket(state, event)
      if (typeof ticket === 'string') return ticket
      if (event.cap !== undefined && !isCount(event.cap)) return 'the retry cap of a build is a whole number of passes'
      return isText(event.run) ? undefined : 'a build names its run'
    }
    case 'board:build-died': {
      const ticket = buildingTicket(state, event)
      if (typeof ticket === 'string') return ticket
      if (!isCount(event.pass)) return 'a build that died names the pass that died'
      return isText(event.failure) ? undefined : 'a build that died has the failure that the fresh pass reads'
    }
    case 'board:run-waiting': {
      const run = runOf(state, event)
      if (typeof run === 'string') return run
      return typeof event.waiting === 'boolean' ? undefined : 'a run waits for a healthy machine or does not'
    }
    case 'board:pass-ended': {
      const ticket = buildingTicket(state, event)
      if (typeof ticket === 'string') return ticket
      if (!isCount(event.pass)) return 'a pass has a number'
      if (event.result !== 'green' && event.result !== 'red') return 'a pass ends green or red'
      if (event.result === 'red' && !isText(event.class)) return 'a red pass has the class of its failure'
      if (event.cost !== undefined && !(typeof event.cost === 'number' && Number.isFinite(event.cost) && event.cost >= 0))
        return 'the cost is dollars of zero or more'
      if (event.lines !== undefined && !isNames(event.lines)) return 'the lines of a pass are the ids of its failed grade lines'
      if (event.fingerprint !== undefined && !isText(event.fingerprint)) return 'the fingerprint of a pass is text'
      if (event.ids !== undefined && !isNames(event.ids)) return 'the ids of a pass name what was red'
      if (event.masked !== undefined && !isMasked(event.masked)) return 'the masked tests of a pass name their check and their tests'
      if (event.flaky !== undefined && !isNames(event.flaky)) return 'the flaky checks of a pass are check names'
      if (event.hint !== undefined && !isText(event.hint)) return 'the hint is the cause that the builder named, as text'
      return undefined
    }
    case 'board:over-budget': {
      const ticket = buildingTicket(state, event)
      if (typeof ticket === 'string') return ticket
      if (!isDollars(event.total) || !isDollars(event.line)) return 'an over-budget flag names the ticket total and the line it crossed, in dollars'
      return ticket.overBudget ? `${ticket.id} is flagged over budget already` : undefined
    }
    case 'board:budget-spent': {
      const run = runOf(state, event)
      if (typeof run === 'string') return run
      if (run.endedAt) return `run ${run.id} ended already`
      if (run.budget === undefined) return `run ${run.id} has no budget`
      return typeof event.spent === 'number' && Number.isFinite(event.spent) ? undefined : 'the spent budget names what the run cost, in dollars'
    }
    case 'board:graded': {
      const ticket = buildingTicket(state, event)
      if (typeof ticket === 'string') return ticket
      if (!isCount(event.pass)) return 'a grade has the number of its pass'
      if (!isLines(event.lines)) return 'a grade has a list of lines, each with an item, a score from 1 to 5, a gap and three flags'
      if (!isNames(event.missing)) return 'a grade names the items it left out'
      return undefined
    }
    case 'board:held-out': {
      const ticket = buildingTicket(state, event)
      if (typeof ticket === 'string') return ticket
      if (!isCount(event.pass)) return 'a held-out result has the number of its pass'
      if (!isHeld(event.lines)) return 'a held-out result has a line for each step, with its id, its text, its result and a note'
      return undefined
    }
    case 'board:held-final': {
      if (!isText(event.id)) return 'the event names no ticket'
      if (!state.tickets.has(event.id)) return `no ticket ${event.id} on the board`
      if (!isHeld(event.lines)) return 'a final held-out result has a line for each step, with its id, its text, its result and a note'
      return undefined
    }
    case 'board:session-started': {
      const ticket = buildingTicket(state, event)
      if (typeof ticket === 'string') return ticket
      if (!isText(event.session)) return 'a session has an id'
      if (!isCount(event.pid)) return 'a session names its process'
      if (!isText(event.log)) return 'a session names its session log'
      return ticket.session ? `${ticket.id} has an open session ${ticket.session.id}` : undefined
    }
    case 'board:session-ended': {
      if (!isText(event.id)) return 'the event names no ticket'
      const ticket = state.tickets.get(event.id)
      if (!ticket) return `no ticket ${event.id} on the board`
      return ticket.session && ticket.session.id === event.session ? undefined : `${ticket.id} has no open session ${String(event.session)}`
    }
    case 'board:main-checked': {
      const run = runOf(state, event)
      if (typeof run === 'string') return run
      if (!isText(event.commit) || !isText(event.check)) return 'a main-line check names its commit and its check'
      if (typeof event.red !== 'boolean') return 'a main-line check is red or not'
      return event.seen === 'base' || event.seen === 'held-out' ? undefined : 'a main-line check is seen by a base check or a held-out run'
    }
    default:
      if ((ARBITER_TYPES as readonly string[]).includes(event.type)) return arbiterRefusal(state, event)
      return (DECISION_TYPES as readonly string[]).includes(event.type) ? decisionRefusal(state, event) : `no rule for ${event.type}`
  }
}

/** Applies a loop event that `loopRefusal` accepted. */
export function applyLoop(state: BoardState, event: BoardEvent): void {
  switch (event.type) {
    case 'board:run-started': {
      const old = state.runs.get(event.run as string)
      const stamp = { commit: event.commit as string, ...(typeof event.changes === 'string' ? { changes: event.changes } : {}) }
      if (old) {
        old.pid = event.pid as number
        old.stamp = stamp
        delete old.stopped
        if (isDollars(event.budget)) old.budget = event.budget
        return
      }
      state.runs.set(event.run as string, {
        id: event.run as string,
        subtree: event.subtree as string,
        pid: event.pid as number,
        stamp,
        startedAt: event.at,
        mainChecks: [],
        cost: 0,
        arbiter: { gap: 0, dispute: 0 },
        ...(isDollars(event.budget) ? { budget: event.budget } : {}),
        ...(isText(event.plan) ? { plan: event.plan } : {}),
      })
      return
    }
    case 'board:run-stopped': {
      const run = state.runs.get(event.run as string) as Run
      run.pid = null
      run.stopped = event.reason as string
      return
    }
    case 'board:run-ended': {
      const run = state.runs.get(event.run as string) as Run
      run.pid = null
      delete run.stopped
      run.endedAt = event.at
      run.digest = event.digest as string
      run.gate = 'open'
      return
    }
    case 'board:gate-approved': {
      const run = state.runs.get(event.run as string) as Run
      run.gate = 'approved'
      run.approvedBy = event.actor
      return
    }
    case 'board:cards-proposed':
      ;(state.runs.get(event.run as string) as Run).proposed = event.cards as string[]
      return
    case 'board:build-started': {
      const ticket = state.tickets.get(event.id as string) as Ticket
      ticket.builds++
      ticket.free = 0
      delete ticket.died
      delete ticket.named
      delete ticket.question
      if (isCount(event.cap)) ticket.cap = event.cap
      if (isText(event.branch)) ticket.branch = event.branch
      ticket.run = event.run as string
      return
    }
    case 'board:build-died': {
      const ticket = state.tickets.get(event.id as string) as Ticket
      ticket.died = {
        pass: event.pass as number,
        failure: event.failure as string,
        ...(isText(event.obligation) ? { obligation: event.obligation } : {}),
      }
      return
    }
    case 'board:run-waiting': {
      const run = state.runs.get(event.run as string) as Run
      if (event.waiting) run.waiting = true
      else delete run.waiting
      return
    }
    case 'board:pass-ended': {
      const ticket = state.tickets.get(event.id as string) as Ticket
      ticket.passes++
      // The next pass of a build that died is the fresh one: the death is no longer the news (#build-died).
      if (event.class !== 'died') delete ticket.died
      if (typeof event.cost === 'number') {
        ticket.cost += event.cost
        const run = ticket.run === undefined ? undefined : state.runs.get(ticket.run)
        if (run) run.cost += event.cost
      }
      if (isMasked(event.masked)) {
        for (const entry of event.masked) {
          const known = ticket.masked.find((m) => m.check === entry.check)
          if (known) known.tests = [...new Set([...known.tests, ...entry.tests])]
          else ticket.masked.push({ check: entry.check, tests: [...entry.tests] })
        }
      }
      if (event.result !== 'red') return
      if (isNames(event.ids) && event.ids.length > 0) ticket.lastRed = { at: event.at, ids: event.ids }
      if ((COUNTED_CLASSES as readonly unknown[]).includes(event.class)) {
        ticket.spent++
        // Only a failure that costs a pass can repeat. A free pass leaves the count of repeats as it was (#build-no-progress).
        if (isText(event.fingerprint)) {
          ticket.repeat = Math.min(ticket.fingerprints.filter((seen) => seen === event.fingerprint).length, REPEAT_STOP)
          ticket.fingerprints.push(event.fingerprint)
        }
      } else if (event.class !== 'offline') ticket.free++ // an offline pass is free and outside the ceiling of free passes (#build-offline-class)
      return
    }
    case 'board:over-budget':
      ;(state.tickets.get(event.id as string) as Ticket).overBudget = { total: event.total as number, line: event.line as number }
      return
    case 'board:budget-spent':
      ;(state.runs.get(event.run as string) as Run).budgetSpent = event.spent as number
      return
    case 'board:graded': {
      const ticket = state.tickets.get(event.id as string) as Ticket
      ticket.lastGrade = { pass: event.pass as number, lines: event.lines as GradeLine[], missing: event.missing as string[] }
      return
    }
    case 'board:held-out': {
      const ticket = state.tickets.get(event.id as string) as Ticket
      const latest = new Map((ticket.held ?? []).map((line) => [line.step, line]))
      for (const line of event.lines as HeldLine[]) latest.set(line.step, line)
      ticket.held = [...latest.values()]
      return
    }
    case 'board:held-final': {
      // The final run files nothing: its result is a line of the digest, and the next final run replaces it (#val-heldout-g2).
      ;(state.tickets.get(event.id as string) as Ticket).heldFinal = event.lines as HeldLine[]
      return
    }
    case 'board:session-started':
      ;(state.tickets.get(event.id as string) as Ticket).session = { id: event.session as string, pid: event.pid as number, log: event.log as string }
      return
    case 'board:session-ended':
      delete (state.tickets.get(event.id as string) as Ticket).session
      return
    case 'board:main-checked': {
      const run = state.runs.get(event.run as string) as Run
      const check = {
        commit: event.commit as string,
        check: event.check as string,
        red: event.red as boolean,
        seen: event.seen as 'base' | 'held-out',
      }
      // One entry for each commit, check and place, so a base result that serves several builds counts once (#build-main-red).
      if (!run.mainChecks.some((m) => m.commit === check.commit && m.check === check.check && m.seen === check.seen)) run.mainChecks.push(check)
      return
    }
    default:
      if ((ARBITER_TYPES as readonly string[]).includes(event.type)) applyArbiter(state, event)
      else applyDecision(state, event)
  }
}

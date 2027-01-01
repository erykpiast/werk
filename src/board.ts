/**
 * The ticket board's state. See #ui-board, #ui-board-columns, #ui-board-control.
 *
 * Tickets are units of build work, not decisions (#plan-ticket), so their state does not go in
 * .werk/log.jsonl. It goes in its own append-only file, .werk/board.jsonl, with the same
 * {seq, at, actor, type, payload} shape. foldBoard() is pure: the same events give the same
 * board, and the server, the CLI and the build loop all read it the same way.
 *
 * A ticket id is "<subtree id>/<NN>", for example "st-build-steps/03". The ticket's text stays
 * in .werk/tickets/<subtree id>/<NN>.md; this file holds only where the ticket is and what
 * happened to it. A later plan of the same subtree extends the same tickets (#plan-extend).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { journalEvent } from './journal.ts'
import { paths } from './project.ts'
import type { CardPrint } from './ticket-watch.ts'
import type { Stamp } from './stamp.ts'
import type { AgentDecision } from './decisions.ts'
import type { NamedCause } from './build-prompt.ts'
import type { RedGroup } from './final-sort-text.ts'
import type { JudgedAction, Verdict } from './step-judge-text.ts'
import type { RedCheck } from './loop-prompt.ts'
import type { Judged } from './monitor-judge.ts'

/** The check name a cited-card change holds a ticket with (#plan-ticket-watch). A later plan's
 *  record of the cited cards lifts it. */
export const CITED_CHANGED = 'cited-changed'

export const COLUMNS = ['blocked', 'ready', 'building', 'merging', 'done'] as const
export type Column = (typeof COLUMNS)[number]

/** How one build session of a ticket ended. `died`: its process was gone with the session
 *  still open, and the server wrote the end (#build-died). */
export type BuildEnd = 'green' | 'red' | 'cap' | 'stopped' | 'silence' | 'error' | 'died' | 'question'

/** The step of `werk plan` that runs now (#ui-board-plan). */
export type PlanStep = 'spec' | 'tickets' | 'checks'
/** A follow-up is a plan miss or a build miss, found at review or after merge (#ms-outcome-followup). */
export type FollowUpClass = 'plan' | 'build'
export type FollowUpFound = 'review' | 'after-merge'
/** How one `werk plan` ended. `error` is a throw the plan did not expect. */
export type PlanEnd = 'ok' | 'blocked' | 'agent-error' | 'spec-invalid' | 'error'
/** The color of a plan card (#ui-board-plan). Creating while its agents run, stopped when the
 *  last plan did not end ok, then building until every ticket of the plan is done or archived.
 *  Validating is set by the board's reader, not by the fold: every ticket is done but the run
 *  still works, on its final held-out run. */
export type PlanState = 'creating' | 'stopped' | 'building' | 'validating' | 'done'

export type BoardEventMap = {
  /** `werk plan` wrote this ticket. It enters blocked or ready, from its blocked_by. */
  'ticket.planned': {
    id: string
    run: string
    file: string
    title: string
    blockedBy: string[]
    /** The soft order (#plan-tickets-review-order): tickets this one builds after when they can
     *  merge. It delays the ticket and never blocks it. */
    after?: string[]
    /** A follow-up for red held-out steps after this ticket's merge (#build-merge). */
    followUpOf?: string
    /** The held-out step ids the follow-up exists to make green. */
    steps?: string[]
    /** The follow-up reworks a merged ticket after a decision it was built on changed
     *  (#st-followup-one-open). */
    rework?: true
    /** The follow-up repairs a red main line (#build-merge-red, #build-full-suite-main). Its
     *  checks run every test, because a red test can lie outside its change set. */
    redMain?: true
    /** The run monitor filed this ticket for the problem with this key (#build-run-monitor).
     *  Such a ticket builds first, and no held-out step is written for it. */
    monitor?: string
    /** The flaky tests that the ticket lists (#build-flaky-ticket). */
    flaky?: string[]
  }
  /** A column change. `reason` is required for an agent's move between blocked and ready. */
  'ticket.moved': {
    id: string
    to: Column
    reason?: string
    /** The failed set check that holds the ticket in blocked (#plan-ticket-checks). Only a move
     *  to ready lifts it. */
    check?: string
    /** How the merge loop ended, on its move of a ticket it left in building or merging back
     *  to ready (#build-column-live). The next loop builds such a ticket first. */
    loopStop?: string
  }
  /** The full order of the ready column after a person dragged one ticket. */
  'ticket.reordered': { ids: string[] }
  /** A person's trigger on a ready ticket. It moves nothing: it waits on the ticket until a run
   *  acts on it (#ui-board-control-trigger-waits). */
  'ticket.triggered': { id: string }
  /** `reason` is set when a plan archived the ticket because the subtree's spec no longer needs
   *  it (#plan-archive), and on every archive from the command line (#agents-cli-tickets) or
   *  from the board (#ui-board-control). Older events from the board carry none. */
  'ticket.archived': {
    id: string
    reason?: string
    /** The subtree whose restart ended this ticket's unfinished work (#ui-build-resume). A
     *  restart is a kind of stop, so the fact is structured, not read from the reason
     *  (#ms-outcome-interv). */
    restart?: string
  }
  /** `reason` is required from the command line (#agents-cli-tickets). Older events carry none. */
  'ticket.restored': { id: string; reason?: string }
  /** The builder named the cause of the failure before its pass (#build-dispute-builder-names-cause-last).
   *  `lines`: the grader lines a false finding disputes. `question`: what no card answers, for a
   *  spec gap. The record is a hint: it never makes a pass free (#build-retry-cap). */
  'ticket.cause': { id: string; cause: NamedCause; reason: string; lines?: string[]; question?: string }
  /** A later plan of the same subtree rewrote this open ticket in place (#plan-extend). */
  'ticket.revised': { id: string; title: string; blockedBy: string[]; steps?: string[]; flaky?: string[] }
  /** A plan recorded the cards this ticket cites, as they were at the plan (#plan-ticket-watch).
   *  It lifts a hold for a changed cited card: the plan kept or rewrote the ticket against
   *  the cards as they are now. */
  'ticket.cites': { id: string; cards: Record<string, CardPrint> }
  /** A green build recorded the cards this ticket's builds proposed, as they were then
   *  (#build-missing-decision). The ticket answers to them like to its cited cards. */
  'ticket.proposals': { id: string; cards: Record<string, CardPrint> }
  /** A proposal this merged ticket was built on changed or went, and `followUp` reworks it. A
   *  rework that failed its own checks is on the board parked (#plan-ticket-checks).
   *  `reason` names each change, so the same change files one follow-up only. */
  'ticket.decision-changed': { id: string; reason: string; followUp?: string; seen?: { source: string; events: number; cards: number } }
  /** A builder session started. `log` is the path of its live event stream, for the preview.
   *  A build runs only inside a run (#build-run-only), so its process is the run's, which
   *  run.started names. */
  /** `pid`: the process of the loop that runs the session (#pipe-builder-running-loop). */
  'ticket.build.started': { id: string; loopRun: string; log?: string; stamp?: Stamp; pid?: number }
  /** One builder pass finished. Retries are counted from these. */
  /** `free`: this pass ended on a spec gap. `freed`: this pass named the pass before it a spec
   *  gap. Neither counts against the cap (#build-retry-cap). */
  /** `fingerprint` and `class`: the failure record of a red pass (#build-failure-record). A pass
   *  whose class is not charged is `free` (#build-router). */
  'ticket.pass': {
    id: string
    loopRun: string
    pass: number
    green: boolean
    free?: true
    freed?: number
    fingerprint?: string
    class?: string
  }
  /** The first pass whose total across the ticket's builds crossed the over-budget line. The
   *  build goes on (#build-budget-money). */
  'ticket.over-budget': { id: string; loopRun: string; pass: number; spentUsd: number; lineUsd: number }
  /** `costUsd`: what the build's sessions cost, for the ticket's money lines (#build-budget-money). */
  'ticket.build.ended': { id: string; loopRun: string; result: BuildEnd; detail?: string; costUsd?: number }
  /** The merge queue tried this ticket on the main line (#build-merge). Red sends it back
   *  to building; `detail` is the failure its next pass reads. `conflict`: git could not
   *  merge the branch at all, before any check ran (#build-conflict). `failedChecks`: the
   *  checks that were red on a green merge; a follow-up ticket fixes them (#build-merge-red). */
  'ticket.merge': {
    id: string
    green: boolean
    commit?: string
    branch?: string
    cmd?: string
    code?: number
    detail?: string
    /** Every red check of a merge that a red check refused, for the next builder. */
    checks?: RedCheck[]
    conflict?: boolean
    failedChecks?: string[]
    /** The red tests of each red check of a green merge, but not of a check that could not judge
     *  the code. A green full run on the same commit shows them flaky (#build-flaky-ticket). */
    red?: Array<{ cmd: string; tests: string[] }>
  }
  /** The step author wrote this ticket's held-out steps, or failed to (#val-heldout-steps). */
  /** `rewritten`: the source cards that changed, when the step author rewrote the steps
   *  (#val-heldout-fresh). */
  'ticket.steps': { id: string; file?: string; count: number; error?: string; rewritten?: string[] }
  /** The judge read a red held-out step of this ticket (#val-heldout-own-leaves): `step` is
   *  its id and name, `action` what became of it. A rewrite or a drop holds the card and the
   *  words of it that rule the step out. */
  'ticket.step-judged': {
    id: string
    step: string
    action: JudgedAction
    verdict?: Verdict
    why: string
    card?: string
    quote?: string
    /** The follow-up that the ticket's build filed for a product fault. */
    followUp?: string
  }
  /** The test of this step was written again with the judge's reason, and ran once
   *  (#val-heldout-judge-wrong-test). `detail`: what that run saw. */
  'ticket.step-repaired': { id: string; step: string; result: 'pass' | 'fail' | 'not-run'; why: string; detail?: string }
  /** The held-out set ran after this ticket's merge (#val-heldout-g2). `failed` names the red
   *  steps; `binderErrors` the steps the binder could not run, which are not run, not red, and
   *  file no follow-up (#val-heldout-notrun). `groups`: on the final run, the red steps grouped by
   *  the error they end in, each with its named cause (#val-heldout-final-sort). */
  'ticket.heldout': {
    id: string
    green: boolean
    failed?: string[]
    followUp?: string
    followUps?: string[]
    binderErrors?: string[]
    groups?: RedGroup[]
    /** On the final run: the commit it ran on and the steps that passed there, for the judge of
     *  a step that turns red later. */
    commit?: string
    passed?: string[]
  }
  /** The person asked to change the work this done ticket delivered (#ms-outcome-followup). The
   *  chat agent records it. `catchable` is set for a build miss only (#ms-outcome-escape).
   *  `of` makes this record a correction of the ticket's record number `of`, counted from 1. */
  'ticket.followup': { id: string; class: FollowUpClass; found: FollowUpFound; why: string; catchable?: boolean; of?: number }
  /** Written at the start of every `werk run`. v0 always records feature (#werk-loop-tier,
   *  #st-tier-default): silence means feature, and the event is written anyway. */
  'run.tier': { run: string; tier: 'feature' }
  /** A `werk run` process took this run. While `pid` is alive, that run acts on a trigger of
   *  one of its tickets (#ui-board-control). */
  'run.started': { run: string; pid: number; stamp?: Stamp }
  /** `proposals`: the cards the run's builders proposed that still wait for a person
   *  (#build-missing-decision). */
  'run.ended': { run: string; end: string; proposals?: string[]; detail?: string }
  /** The run waits for a healthy machine before it builds ticket `id` again (#build-machine-healthy). */
  'run.machine.waiting': { run: string; id: string }
  /** That wait ended: the machine is healthy, or `stopped` when a stop ended it. */
  'run.machine.healthy': { run: string; id: string; stopped?: true }
  /** `werk plan` started on the subtree `run` (#ui-board-plan). `pid` lets the board tell a
   *  plan that died without ending from one that still runs. */
  'plan.started': { run: string; pid?: number }
  /** The map's Build button started a plan and then the merge loop over the subtree `run`, as
   *  one detached process that leads its own process group (#ui-build-button). */
  'build.started': { run: string; pid: number }
  /** That process ended, or a person stopped it. */
  'build.ended': { run: string; detail?: string }
  /** The plan moved to a step. `log` is the stream-event log of that step's agent. */
  'plan.step': { run: string; step: PlanStep; log?: string }
  /** The plan ended. `step` names the agent of an agent error. */
  'plan.ended': { run: string; result: PlanEnd; step?: PlanStep; detail?: string; planned?: string[]; archived?: string[] }
  /** The cards-cited check over the plan's current scope, after a map change. It blocks no
   *  ticket, because it names none (#plan-ticket-checks, #plan-ticket-watch). */
  'run.cited': { run: string; ok: boolean; detail: string }
  /** The project's target repository, where every ticket builds and merges (#build-target).
   *  An absolute path, set with `werk target`. The last one holds. There is no default. */
  'project.target': { repo: string }
  /** A gate stopped the run and waits for a person, for the run tree at `tip`. */
  'gate.waiting': { run: string; gate: Gate; tip: string; reason: string }
  /** A person passed the gate for the run tree at `tip`. */
  'gate.passed': { run: string; gate: Gate; tip: string }
  /** An agent of the run made a decision no card gave (#build-agent-decisions). `id` is the
   *  ticket whose build made it. */
  'ticket.decision': { id: string } & Omit<AgentDecision, 'ticket' | 'at' | 'card'>
  /** The card that holds a decision, as the review at the end of the run recorded it
   *  (#build-run-review). `amend`: the card was in the map already, with a proposed change. */
  'ticket.decision.carded': { id: string; decision: string; card: string; amend?: true }
  /** The review read a decision and no card records it, with its reason (#build-run-review). */
  'ticket.decision.no-card': { id: string; decision: string; why: string }
  /** The card recorded for a decision is not in the map, so the decision waits again. */
  'ticket.decision.open': { id: string; decision: string }
  /** A later verdict of the judge replaced a question about a held-out step (#val-heldout-own-leaves). */
  'ticket.decision.superseded': { id: string; decision: string; why: string }
  /** A build of ticket `id` opened its card obligation, before any code (#build-card-obligation). */
  'ticket.obligation': { id: string; obligation: string; cites: string[] }
  /** A pass closed the obligation with "no new decision" and named the cards its choices came
   *  from (#werk-cli-followed). */
  'ticket.followed': { id: string; obligation: string; cards: string[] }
  /** The run ended and wrote what a person reviews at G2 (#build-run-digest). */
  'run.digest': { run: string; text: string; merged: number; parked: number; decisions: number; questions: number }
  /** What the run monitor tells a person: a problem of the run that no ticket takes, once for
   *  each `key` in a run (#build-run-monitor). */
  'run.monitor': { run: string; key: string; text: string }
  /** What the agent session of a run monitor finding decided (#build-run-monitor). `ticket` with
   *  `judged`: the ticket it filed and the agent's words, which a later rewrite keeps. `closed`:
   *  the agent said that no ticket can fix this problem, so no session judges it again in the
   *  run. `skipped`: the flaky tests that get no ticket. */
  'run.judged': { run: string; key: string; why: string; ticket?: string; judged?: Judged; closed?: true; skipped?: string[] }
  /** The full run on the main line started at `commit`; `run.full-suite` ends it. A run that
   *  stops before the end writes no end (#build-full-suite-main). */
  'run.full-suite.started': { run: string; ticket: string; commit: string }
  /** Every test ran on the main line at `commit`, the merge of `ticket` (#build-full-suite-main).
   *  `flaky` on a check: it was red and then green on the rerun, and these tests were red.
   *  `failed` holds the red checks, none when the line is green. `checks`: how long each one took,
   *  `limit` when werk killed it (#build-check-time-hard), `silent` when the kill was for no
   *  output, `left` the processes it left behind, and `slow` its slow test lines. `error`: the
   *  run could not judge the line. */
  'run.full-suite': {
    run: string
    ticket: string
    commit: string
    ms: number
    failed: string[]
    checks?: Array<{
      cmd: string
      ms: number
      ok: boolean
      limit?: true
      silent?: true
      left?: number
      slow?: string[]
      flaky?: string[]
      file?: string
    }>
    followUp?: string
    error?: string
  }
}

export type BoardEventType = keyof BoardEventMap

/** The gates of #pipeline. v0 runs only G2, at the end of build. */
export type Gate = 'G1' | 'G2' | 'G3'

export type BoardEvent<T extends BoardEventType = BoardEventType> = {
  seq: number
  at: string
  actor: 'you' | 'agent'
  type: T
  payload: BoardEventMap[T]
}

export type Ticket = {
  id: string
  run: string
  file: string
  title: string
  blockedBy: string[]
  /** The soft order: `nextToBuild` reads it, and nothing else holds a ticket on it. */
  after?: string[]
  column: Column
  /** Rank inside its column. Only the ready column is ordered by hand. */
  order: number
  archived: boolean
  /** The reason given with the last move that had one: an agent's move between blocked and
   *  ready, a red merge sent back to building, or a refused build sent back to ready. */
  reason?: string
  /** When the ticket entered its current column. Drives the drawer's time-in-column counter. */
  since: string
  /** True while a builder session runs. Drives the pulse. */
  live: boolean
  /** When the live session started. Cleared with live. */
  liveSince?: string
  /** The loop process that runs the live session, from its start (#pipe-builder-running-loop). */
  livePid?: number
  loopRun?: string
  log?: string
  /** Builder passes across every session of this ticket. A retry is every pass after the first. */
  passes: number
  /** The failed passes that do not count against the cap: a pass whose failure record is not
   *  charged, and a pass whose process died (#build-retry-cap, #build-died). */
  freePasses: number
  /** The passes that counted against the cap when a person last moved the ticket out of a
   *  stuck stop. The next builds start a new budget from there (#build-retry-cap). */
  spentBefore: number
  /** What every build of this ticket cost, in dollars (#build-budget-money). */
  costUsd: number
  lastEnd?: BuildEnd
  /** Ids in blocked_by that are not done yet. */
  openBlockers: string[]
  /** A failed set check holds the ticket in blocked, done blockers or not (#plan-ticket-checks). */
  heldBy?: string
  /** A held-out step that ran after this ticket's merge failed. */
  heldOutRed: boolean
  heldOutFailed: string[]
  /** The steps the binder could not run after this ticket's merge: not red, not green
   *  (#val-heldout-notrun). Each entry is the step and the binder's reason. */
  heldOutNotRun: string[]
  /** The follow-ups the last held-out run after this merge filed, one per source ticket of its
   *  red steps (#st-heldout-followup-per-ticket). `followUp` is the first, for the badge. */
  followUps?: string[]
  followUp?: string
  followUpOf?: string
  rework?: true
  redMain?: true
  /** The run monitor's problem key, on a ticket it filed (#build-run-monitor). */
  monitor?: string
  steps?: string[]
  /** The last merge-queue try and the ticket branch it took. */
  lastMerge?: BoardEventMap['ticket.merge']
  /** Every merge of this ticket that git could not make, and how many came in a row with no
   *  other merge result between them (#build-conflict). */
  conflicts: number
  conflictStreak: number
  /** Set while the ticket sits in ready because a merge loop stopped (#build-column-live). */
  loopStop?: string
  /** A person's trigger that no run acted on yet (#ui-board-control-trigger-waits). */
  triggered?: boolean
  /** The cited cards as the last plan saw them (#plan-ticket-watch). Unset before any plan
   *  recorded them, and then nothing watches the ticket. */
  cites?: Record<string, CardPrint>
  /** The cards this ticket's builds proposed, as the last green build saw them
   *  (#build-missing-decision). */
  proposals?: Record<string, CardPrint>
  /** The last change to those proposals that filed a follow-up, in words. */
  decisionChanged?: string
  /** The decisions the agents of this ticket's builds made, in order (#build-agent-decisions). */
  decisions: AgentDecision[]
  /** One card obligation per build of the ticket, in order (#build-card-obligation). */
  obligations: BuildObligation[]
}

/** A build's card obligation. The cards that answer it are on the map, by its id. */
export type BuildObligation = {
  id: string
  at: string
  cites: string[]
  /** Set when the pass recorded "no new decision": the cards its choices came from. #werk-cli-followed */
  followed?: string[]
}

export type RunState = {
  tier?: 'feature'
  /** The `werk run` process that holds this run, until it ends. It may have died without
   *  ending, so a reader checks it is alive. */
  pid?: number
  /** When the last `werk run` of the subtree started. */
  startedAt?: string
  /** Per gate, the last waiting and the last passed run tree. */
  gates: Partial<Record<Gate, { waiting?: string; passed?: string; reason?: string }>>
  /** The last cards-cited result after a map change, if one was recorded. */
  cited?: { ok: boolean; detail: string }
  /** The last digest the run wrote at its end (#build-run-digest). */
  digest?: BoardEventMap['run.digest']
  /** What the run monitor told a person, oldest first (#build-run-monitor). */
  told?: string[]
  /** The tickets the run waits to build again until the machine is healthy
   *  (#build-machine-healthy). A run that starts or ends waits for nothing. */
  machineWaits: string[]
}

/** One card per planned subtree (#ui-board-plan). A later plan of the subtree takes the same
 *  card (#plan-extend); a run with tickets from before plans were recorded gets one too. */
export type Plan = {
  run: string
  /** True from plan.started to plan.ended. Drives the pulse. */
  live: boolean
  pid?: number
  /** The process group of a build the map's Build button started, until it ends. It may have
   *  died without ending, so a reader checks it is alive (#ui-build-button). */
  buildPid?: number
  startedAt?: string
  endedAt?: string
  step?: PlanStep
  /** The agent logs of the last plan, one per step that has one, in step order. */
  logs: Array<{ step: PlanStep; path: string }>
  result?: PlanEnd
  /** The failed step of an agent error. */
  failedStep?: PlanStep
  detail?: string
  planned: string[]
  archived: string[]
  state: PlanState
  /** The plan's tickets, archived ones included, in id order. */
  tickets: string[]
}

/** A board log line the fold did not apply, and why (#pipe-ticket-moves). */
export type SetAside = { seq: number; type: BoardEventType; id: string; why: string }

export type Board = {
  tickets: Map<string, Ticket>
  runs: Map<string, RunState>
  plans: Map<string, Plan>
  /** The project's target repository (#build-target), unset until `werk target` sets it. */
  target?: string
  seq: number
  /** The moves, archives and restores the fold refused, in log order. The list reports them
   *  (#agents-cli-tickets). */
  setAside: SetAside[]
}

/** Every column change a card names, from → to (#pipe-ticket-moves). A done ticket never moves. */
export const ALLOWED_MOVES: Record<Column, readonly Column[]> = {
  blocked: ['ready'],
  ready: ['blocked', 'building'],
  building: ['merging', 'ready', 'blocked'],
  merging: ['ready', 'building', 'done'],
  done: [],
}

/**
 * Why a move of `t` to `to` is refused, or undefined when a card names it (#pipe-ticket-moves).
 * An event that names the column the ticket is already in changes no column: it restates the
 * reason or a hold, so it passes, except on a done ticket. `tickets` gives the blockers' columns,
 * because the move into building takes a ticket with no open blocker only.
 */
export function moveRefusal(t: Ticket, to: Column, tickets: ReadonlyMap<string, Ticket>): string | undefined {
  if (t.archived) return `${t.id} is archived; an archived ticket does not move until it is restored`
  if (t.column === 'done') return `${t.id} is done; a done ticket never moves`
  if (t.column === to) return undefined
  if (!ALLOWED_MOVES[t.column].includes(to)) return `${t.column} → ${to} is a move no card names`
  const open = t.blockedBy.filter((b) => tickets.get(b)?.column !== 'done')
  if (to === 'building' && open.length) return `${t.id} has an open blocker: ${open.join(', ')}`
  return undefined
}

export function readBoard(path = paths.board): BoardEvent[] {
  if (!existsSync(path)) return []
  return (
    readFileSync(path, 'utf8')
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line, i) => {
        try {
          return JSON.parse(line) as BoardEvent
        } catch (err) {
          throw new Error(`${path}:${i + 1} is not valid JSON: ${(err as Error).message}`)
        }
      })
      // A line another program wrote — a target's test that inherited WERK_BOARD — is not a board
      // event. Skipped, it can neither crash a fold nor reset the next seq.
      .filter((e) => typeof e.seq === 'number' && typeof e.payload === 'object' && e.payload !== null)
  )
}

export function appendBoard<T extends BoardEventType>(
  type: T,
  payload: BoardEventMap[T],
  opts: { actor?: 'you' | 'agent'; path?: string; at?: string } = {},
): BoardEvent<T> {
  const path = opts.path ?? paths.board
  mkdirSync(dirname(path), { recursive: true })
  const prev = readBoard(path)
  const event: BoardEvent<T> = {
    seq: prev.length === 0 ? 1 : prev[prev.length - 1].seq + 1,
    at: opts.at ?? new Date().toISOString(),
    actor: opts.actor ?? 'agent',
    type,
    payload,
  }
  appendFileSync(path, JSON.stringify(event) + '\n')
  journalEvent('board', event)
  return event
}

/** New words and blockers for a ticket. The column follows the new blockers the way a planned
 *  ticket's does. A ticket a failed set check holds stays held. */
function reviseTicket(t: Ticket, title: string, blockedBy: string[], at: string): void {
  t.title = title
  t.blockedBy = blockedBy
  const was = t.column
  if (t.column === 'ready' && blockedBy.length > 0) t.column = 'blocked'
  else if (t.column === 'blocked' && !t.heldBy && blockedBy.length === 0) t.column = 'ready'
  if (t.column !== was) t.since = at
}

/** `after` sees the tickets after each event, so a measure over time (#ms-col-time) follows
 *  the same column rules as the board. */
export function foldBoard(events: BoardEvent[], after?: (e: BoardEvent, tickets: ReadonlyMap<string, Ticket>) => void): Board {
  const tickets = new Map<string, Ticket>()
  const runs = new Map<string, RunState>()
  const runOf = (run: string) => runs.get(run) ?? runs.set(run, { gates: {}, machineWaits: [] }).get(run)!
  const plans = new Map<string, Plan>()
  const planOf = (run: string) =>
    plans.get(run) ?? plans.set(run, { run, live: false, logs: [], planned: [], archived: [], state: 'done', tickets: [] }).get(run)!
  let next = 0
  let seq = 0
  let target: string | undefined
  const setAside: SetAside[] = []
  for (const e of events) {
    seq = e.seq
    switch (e.type) {
      case 'ticket.planned': {
        const p = e.payload as BoardEventMap['ticket.planned']
        const known = tickets.get(p.id)
        if (known) {
          // #pipe-board-replan: a second planned event for an id is a replan. An open ticket
          // takes the new words and blockers and keeps its column, reason and archive state;
          // a ticket that started to build is set aside.
          if (known.column === 'ready' || known.column === 'blocked') {
            known.title = p.title
            known.blockedBy = p.blockedBy
            known.after = p.after
          }
          break
        }
        tickets.set(p.id, {
          ...p,
          // #pipe-ticket-start-column: blocked only with an open blocker, one whose ticket is not done.
          column: p.blockedBy.some((b) => tickets.get(b)?.column !== 'done') ? 'blocked' : 'ready',
          since: e.at,
          order: next++,
          archived: false,
          live: false,
          passes: 0,
          freePasses: 0,
          spentBefore: 0,
          costUsd: 0,
          openBlockers: [],
          heldOutRed: false,
          heldOutFailed: [],
          heldOutNotRun: [],
          conflicts: 0,
          conflictStreak: 0,
          decisions: [],
          obligations: [],
        })
        break
      }
      case 'ticket.moved': {
        const p = e.payload as BoardEventMap['ticket.moved']
        const t = tickets.get(p.id)
        // #pipe-ticket-moves: a move no card names is refused in the fold too, and set aside.
        const refused = t ? moveRefusal(t, p.to, tickets) : `no ticket with the id "${p.id}"`
        if (refused || !t) {
          setAside.push({ seq: e.seq, type: e.type, id: p.id, why: refused ?? '' })
          break
        }
        if (t.column !== p.to) t.since = e.at
        // #build-retry-cap: leaving a stuck stop for ready or building starts a new budget.
        if (t.column === 'blocked' && t.heldBy === 'stuck' && (p.to === 'ready' || p.to === 'building'))
          t.spentBefore = t.passes - t.conflicts - t.freePasses
        t.column = p.to
        if (p.to === 'blocked' && p.check) t.heldBy = p.check
        else if (p.to === 'ready') t.heldBy = undefined
        t.loopStop = p.to === 'ready' ? p.loopStop : undefined
        // A run that builds the ticket, or gives it up as stuck, has acted on the trigger.
        if (p.to === 'building' || p.check === 'stuck') t.triggered = undefined
        if (p.reason) t.reason = p.reason
        // A reason says why a ticket sits where it is. Entering building without one starts
        // a new attempt, so an older reason (a refused build, say) no longer applies.
        else if (p.to === 'building') t.reason = undefined
        if (p.to !== 'building') {
          t.live = false
          t.liveSince = undefined
          t.livePid = undefined
        }
        break
      }
      case 'ticket.reordered': {
        const p = e.payload as BoardEventMap['ticket.reordered']
        p.ids.forEach((id, i) => {
          const t = tickets.get(id)
          if (t) t.order = i
        })
        break
      }
      case 'ticket.triggered': {
        const p = e.payload as BoardEventMap['ticket.triggered']
        const t = tickets.get(p.id)
        const refused = !t ? `no ticket with the id "${p.id}"` : t.archived || t.column !== 'ready' ? `${t.id} is not in ready` : undefined
        if (refused || !t) {
          setAside.push({ seq: e.seq, type: e.type, id: p.id, why: refused ?? '' })
          break
        }
        t.triggered = true
        break
      }
      case 'ticket.archived':
      case 'ticket.restored': {
        const p = e.payload as BoardEventMap['ticket.archived']
        const t = tickets.get(p.id)
        const archive = e.type === 'ticket.archived'
        // #pipe-ticket-moves: an archive of an archived ticket, a restore of one that is not, and
        // an archive of a merging or done ticket change nothing and are set aside.
        const refused = !t
          ? `no ticket with the id "${p.id}"`
          : t.archived === archive
            ? `${t.id} is ${archive ? 'already archived' : 'not archived'}`
            : archive && !canArchive(t)
              ? `${t.id} is in ${t.column}; only a ready, blocked or building ticket is archived`
              : undefined
        if (refused || !t) {
          setAside.push({ seq: e.seq, type: e.type, id: p.id, why: refused ?? '' })
          break
        }
        t.archived = archive
        // An archive ends the wait too: a restored ticket is not triggered.
        if (archive) t.triggered = undefined
        // The restore's reason stays on its event: the ticket keeps the reason it was archived with.
        if (archive && p.reason) t.reason = p.reason
        break
      }
      case 'ticket.revised': {
        const p = e.payload as BoardEventMap['ticket.revised']
        const t = tickets.get(p.id)
        if (!t) break
        reviseTicket(t, p.title, p.blockedBy, e.at)
        if (p.steps) t.steps = p.steps
        break
      }
      case 'ticket.cites': {
        const p = e.payload as BoardEventMap['ticket.cites']
        const t = tickets.get(p.id)
        if (!t) break
        t.cites = p.cards
        if (t.heldBy === CITED_CHANGED) {
          t.heldBy = undefined
          t.reason = undefined
          const was = t.column
          t.column = t.blockedBy.length > 0 ? 'blocked' : 'ready'
          if (t.column !== was) t.since = e.at
        }
        break
      }
      case 'ticket.proposals': {
        const p = e.payload as BoardEventMap['ticket.proposals']
        const t = tickets.get(p.id)
        if (t) t.proposals = p.cards
        break
      }
      case 'ticket.decision': {
        const { id, ...d } = e.payload as BoardEventMap['ticket.decision']
        tickets.get(id)?.decisions.push({ ticket: id, ...d, at: e.at })
        break
      }
      case 'ticket.decision.superseded': {
        const p = e.payload as BoardEventMap['ticket.decision.superseded']
        const d = tickets.get(p.id)?.decisions.find((x) => x.decision === p.decision)
        if (d) d.superseded = p.why
        break
      }
      case 'ticket.decision.carded':
      case 'ticket.decision.no-card':
      case 'ticket.decision.open': {
        // The last record wins, and each one replaces the whole of the one before.
        const p = e.payload as { id: string; decision: string; card?: string; amend?: true; why?: string }
        const d = tickets.get(p.id)?.decisions.find((x) => x.decision === p.decision)
        if (!d) break
        delete d.card
        delete d.amend
        delete d.noCard
        if (e.type === 'ticket.decision.carded') Object.assign(d, { card: p.card, ...(p.amend ? { amend: true } : {}) })
        if (e.type === 'ticket.decision.no-card') d.noCard = p.why
        break
      }
      case 'ticket.obligation': {
        const p = e.payload as BoardEventMap['ticket.obligation']
        tickets.get(p.id)?.obligations.push({ id: p.obligation, at: e.at, cites: p.cites ?? [] })
        break
      }
      case 'ticket.followed': {
        // The first record wins. The command refuses a second one, so a later one is a
        // hand-written log line, not a correction.
        const p = e.payload as BoardEventMap['ticket.followed']
        const o = tickets.get(p.id)?.obligations.find((x) => x.id === p.obligation)
        if (o && !o.followed) o.followed = p.cards ?? []
        break
      }
      case 'run.digest': {
        const p = e.payload as BoardEventMap['run.digest']
        runOf(p.run).digest = p
        break
      }
      case 'run.monitor': {
        const p = e.payload as BoardEventMap['run.monitor']
        const r = runOf(p.run)
        r.told = [...(r.told ?? []), p.text]
        break
      }
      case 'ticket.decision-changed': {
        const p = e.payload as BoardEventMap['ticket.decision-changed']
        const t = tickets.get(p.id)
        if (t) t.decisionChanged = p.reason
        break
      }
      case 'run.cited': {
        const p = e.payload as BoardEventMap['run.cited']
        runOf(p.run).cited = { ok: p.ok, detail: p.detail }
        break
      }
      case 'ticket.build.started': {
        const p = e.payload as BoardEventMap['ticket.build.started']
        const t = tickets.get(p.id)
        if (!t) break
        t.live = true
        t.liveSince = e.at
        t.livePid = p.pid
        t.loopRun = p.loopRun
        t.log = p.log
        break
      }
      case 'ticket.pass': {
        const p = e.payload as BoardEventMap['ticket.pass']
        const t = tickets.get(p.id)
        if (!t) break
        t.passes += 1
        t.freePasses += (p.free ? 1 : 0) + (p.freed ? 1 : 0)
        break
      }
      case 'ticket.build.ended': {
        const p = e.payload as BoardEventMap['ticket.build.ended']
        const t = tickets.get(p.id)
        if (!t) break
        t.live = false
        t.liveSince = undefined
        t.livePid = undefined
        t.lastEnd = p.result
        t.costUsd += p.costUsd ?? 0
        // #build-died: the pass that died wrote no ticket.pass. A death is a free pass: it does
        // not count against the cap (#build-retry-cap).
        if (p.result === 'died') {
          t.passes += 1
          t.freePasses += 1
        }
        break
      }
      case 'ticket.merge': {
        const p = e.payload as BoardEventMap['ticket.merge']
        const t = tickets.get(p.id)
        if (!t) break
        t.lastMerge = p
        if (p.conflict) {
          t.conflicts += 1
          t.conflictStreak += 1
        } else t.conflictStreak = 0
        break
      }
      case 'run.tier': {
        const p = e.payload as BoardEventMap['run.tier']
        runOf(p.run).tier = p.tier
        break
      }
      case 'run.started': {
        const p = e.payload as BoardEventMap['run.started']
        const r = runOf(p.run)
        r.pid = p.pid
        r.startedAt = e.at
        r.machineWaits = []
        // A gate waits only after a run ended at it. A run that starts again no longer waits.
        for (const g of Object.values(r.gates)) {
          g.waiting = undefined
          g.reason = undefined
        }
        break
      }
      case 'run.ended': {
        const r = runOf((e.payload as BoardEventMap['run.ended']).run)
        r.pid = undefined
        r.machineWaits = []
        break
      }
      case 'run.machine.waiting':
      case 'run.machine.healthy': {
        const p = e.payload as BoardEventMap['run.machine.waiting']
        const r = runOf(p.run)
        r.machineWaits = r.machineWaits.filter((id) => id !== p.id)
        if (e.type === 'run.machine.waiting') r.machineWaits.push(p.id)
        break
      }
      case 'plan.started': {
        const p = e.payload as BoardEventMap['plan.started']
        // A new plan of the subtree replaces what the last one showed, not its tickets.
        Object.assign(planOf(p.run), {
          live: true,
          pid: p.pid,
          startedAt: e.at,
          endedAt: undefined,
          step: undefined,
          logs: [],
          result: undefined,
          failedStep: undefined,
          detail: undefined,
          planned: [],
          archived: [],
        })
        break
      }
      case 'build.started': {
        const p = e.payload as BoardEventMap['build.started']
        planOf(p.run).buildPid = p.pid
        break
      }
      case 'build.ended': {
        planOf((e.payload as BoardEventMap['build.ended']).run).buildPid = undefined
        break
      }
      case 'plan.step': {
        const p = e.payload as BoardEventMap['plan.step']
        const pl = planOf(p.run)
        pl.step = p.step
        if (p.log) pl.logs = [...pl.logs.filter((l) => l.step !== p.step), { step: p.step, path: p.log }]
        break
      }
      case 'plan.ended': {
        const p = e.payload as BoardEventMap['plan.ended']
        const pl = planOf(p.run)
        pl.live = false
        pl.pid = undefined
        pl.endedAt = e.at
        pl.result = p.result
        pl.failedStep = p.step
        pl.detail = p.detail
        pl.planned = p.planned ?? []
        pl.archived = p.archived ?? []
        break
      }
      case 'project.target': {
        target = (e.payload as BoardEventMap['project.target']).repo
        break
      }
      case 'gate.waiting':
      case 'gate.passed': {
        const p = e.payload as BoardEventMap['gate.waiting']
        const r = runOf(p.run)
        const g = r.gates[p.gate] ?? {}
        r.gates[p.gate] = g
        if (e.type === 'gate.waiting') {
          g.waiting = p.tip
          g.reason = p.reason
        } else g.passed = p.tip
        break
      }
      case 'ticket.heldout': {
        const p = e.payload as BoardEventMap['ticket.heldout']
        const t = tickets.get(p.id)
        if (!t) break
        t.heldOutFailed = p.failed ?? []
        t.heldOutNotRun = p.binderErrors ?? []
        // #val-heldout-notrun: a step the binder could not run is not red. A red result that
        // names neither kind stays red: nothing says the steps ran.
        t.heldOutRed = !p.green && (t.heldOutFailed.length > 0 || t.heldOutNotRun.length === 0)
        // #st-heldout-followup-per-ticket: one follow-up per source ticket of the red steps. An
        // older event names one follow-up only.
        t.followUps = p.followUps ?? (p.followUp ? [p.followUp] : [])
        t.followUp = t.followUps[0]
        break
      }
    }
    after?.(e, tickets)
  }
  for (const t of tickets.values()) {
    t.openBlockers = t.blockedBy.filter((b) => tickets.get(b)?.column !== 'done')
    planOf(t.run).tickets.push(t.id)
  }
  for (const pl of plans.values()) {
    pl.tickets.sort()
    pl.state = planState(
      pl,
      pl.tickets.map((id) => tickets.get(id)!),
    )
  }
  return { tickets, runs, plans, target, seq, setAside }
}

/** The color of a plan card, from the plan and its tickets (#ui-board-plan). */
export function planState(pl: Pick<Plan, 'live' | 'result'>, tickets: Array<Pick<Ticket, 'column' | 'archived'>>): PlanState {
  if (pl.live) return 'creating'
  if (pl.result && pl.result !== 'ok') return 'stopped'
  return tickets.some((t) => !t.archived && t.column !== 'done') ? 'building' : 'done'
}

/** Tickets per column, archived ones left out, each column in its own order. */
export function columns(board: Board): Record<Column, Ticket[]> {
  const out = Object.fromEntries(COLUMNS.map((c) => [c, [] as Ticket[]])) as Record<Column, Ticket[]>
  for (const t of board.tickets.values()) if (!t.archived) out[t.column].push(t)
  for (const c of COLUMNS) out[c].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  return out
}

/**
 * The manual moves a person may make (#ui-board-control): the trigger, ready into building,
 * is the only one. A build is never stopped in place: archiving its ticket ends it. Every other
 * column change belongs to an agent or to the merge loop, never to a drag.
 */
export function manualMove(t: Ticket, to: Column): { ok: true } | { ok: false; why: string } {
  if (t.archived) return { ok: false, why: 'an archived ticket does not move' }
  if (t.column === 'ready' && to === 'building') {
    return t.openBlockers.length === 0 ? { ok: true } : { ok: false, why: `blocked by ${t.openBlockers.join(', ')}` }
  }
  if (t.column === 'building' && to === 'ready') return { ok: false, why: 'a build is not stopped in place: archive its ticket to end it' }
  return { ok: false, why: `${t.column} → ${to} is not a person's move` }
}

/** The pid of the `werk run` that holds this run, when that process is still alive. */
export function runHolder(b: Board, run: string, alive: (pid: number) => boolean): number | undefined {
  const pid = b.runs.get(run)?.pid
  return pid !== undefined && alive(pid) ? pid : undefined
}

/** The process group of the subtree's Build-button build, while it is alive. */
export function buildHolder(b: Board, run: string, alive: (pid: number) => boolean): number | undefined {
  const pid = b.plans.get(run)?.buildPid
  return pid !== undefined && alive(pid) ? pid : undefined
}

/**
 * The live process of a run in progress on the subtree `run`, or undefined (#build-run-guard).
 * A run is in progress while a process that drives it is alive: the Build button's process
 * group, a `werk plan`, or a `werk run`. `exempt` names processes that are the caller itself or
 * its parent, so a plan or a merge loop started by the Build button does not refuse itself.
 */
export function runInProgress(b: Board, run: string, alive: (pid: number) => boolean, exempt: number[] = []): number | undefined {
  const plan = b.plans.get(run)
  const pids = [plan?.buildPid, plan?.live ? plan.pid : undefined, b.runs.get(run)?.pid]
  return pids.find((pid): pid is number => pid !== undefined && !exempt.includes(pid) && alive(pid))
}

/**
 * Why a run on `run` may not start now, because a run is in progress on it or on one of its
 * `ancestors` (#build-run-guard). It names the blocking run, whose plan card is on the board.
 * Every start checks it: a plan, a run, a resume, a restart, and the Build button. A run on a
 * descendant does not block.
 */
export function startRefusal(
  b: Board,
  run: string,
  ancestors: string[],
  alive: (pid: number) => boolean,
  exempt: number[] = [],
): { run: string; why: string } | undefined {
  for (const s of [run, ...ancestors]) {
    if (runInProgress(b, s, alive, exempt) !== undefined) {
      return { run: s, why: `a run is in progress on #${s}: see its plan card on the board` }
    }
  }
  return undefined
}

/** The subtree's unfinished work (#ui-build-resume): its tickets that are ready, blocked,
 *  building or merging, archived ones left out. A done ticket is not unfinished. */
export function unfinishedWork(b: Board, run: string): Ticket[] {
  return [...b.tickets.values()].filter((t) => t.run === run && !t.archived && t.column !== 'done').sort((x, y) => x.id.localeCompare(y.id))
}

/**
 * Why the map's Build button may not start a build of `run` now, or undefined when it may
 * (#ui-build-button). `blockers` are the open and proto cards in the plan's scope,
 * undefined when the map has no such card. A subtree with unfinished work offers resume and
 * restart instead (#ui-build-resume).
 */
export function buildRefusal(
  b: Board,
  run: string,
  blockers: string[] | undefined,
  alive: (pid: number) => boolean,
  ancestors: string[] = [],
): string | undefined {
  if (blockers === undefined) return `no card "${run}" in the map`
  if (blockers.length) return `open or proto cards in the scope: ${blockers.join(', ')}`
  if (!b.target) return 'no target repository is set'
  const busy = startRefusal(b, run, ancestors, alive)
  if (busy) return busy.why
  if (unfinishedWork(b, run).length) return `#${run} has unfinished work: resume it, or restart it`
  return undefined
}

/** Why a resume of `run` may not start now (#ui-build-resume): it needs unfinished work. */
export function resumeRefusal(b: Board, run: string, alive: (pid: number) => boolean, ancestors: string[] = []): string | undefined {
  if (!b.target) return 'no target repository is set'
  const busy = startRefusal(b, run, ancestors, alive)
  if (busy) return busy.why
  if (!unfinishedWork(b, run).length) return `#${run} has no unfinished work to resume`
  return undefined
}

/** Why a restart of `run` may not start now. A restart plans again, so the plan scope must be
 *  decided, like the Build button's. */
export function restartRefusal(
  b: Board,
  run: string,
  blockers: string[] | undefined,
  alive: (pid: number) => boolean,
  ancestors: string[] = [],
): string | undefined {
  if (blockers === undefined) return `no card "${run}" in the map`
  if (blockers.length) return `open or proto cards in the scope: ${blockers.join(', ')}`
  if (!b.target) return 'no target repository is set'
  return startRefusal(b, run, ancestors, alive)?.why
}

/** What a restart of `run` ends (#ui-build-resume): it cancels each building ticket's build
 *  and keeps its branch, archives every unfinished ticket, and keeps the done ones. */
export function restartPlan(b: Board, run: string): { cancel: Ticket[]; archive: Ticket[]; keep: Ticket[] } {
  const archive = unfinishedWork(b, run)
  const keep = [...b.tickets.values()]
    .filter((t) => t.run === run && !t.archived && t.column === 'done')
    .sort((x, y) => x.id.localeCompare(y.id))
  return { cancel: archive.filter((t) => t.column === 'building'), archive, keep }
}

/** The lines that say what a restart ends, for its confirmation. */
export function restartLines(run: string, p: ReturnType<typeof restartPlan>): string[] {
  const ids = (ts: Ticket[]) => ts.map((t) => t.id).join(', ')
  return [
    `a restart of #${run} ends the unfinished work:`,
    ...(p.cancel.length ? [`  cancel the build of ${ids(p.cancel)}, and keep each branch`] : []),
    p.archive.length ? `  archive ${ids(p.archive)} (each one can be restored)` : '  nothing to archive',
    ...(p.keep.length ? [`  keep ${ids(p.keep)}, which are done`] : []),
    '  then plan the subtree again from its current spec, and run it',
  ]
}

/**
 * Carry out the ending half of a restart: signal each cancelled build that still has a live
 * process, then archive each unfinished ticket with the reason. `stop` ends one build and says
 * whether it signalled a process. The branches stay.
 */
export function endUnfinishedWork(
  b: Board,
  run: string,
  opts: { path?: string; actor?: 'you' | 'agent'; stop: (t: Ticket) => boolean },
): { cancelled: string[]; archived: string[] } {
  const p = restartPlan(b, run)
  const cancelled = p.cancel.filter((t) => opts.stop(t)).map((t) => t.id)
  for (const t of p.archive)
    appendBoard(
      'ticket.archived',
      { id: t.id, reason: `a restart of #${run} ended the unfinished work`, restart: run },
      { actor: opts.actor, path: opts.path },
    )
  return { cancelled, archived: p.archive.map((t) => t.id) }
}

/** Archive is offered on a ticket that is ready, blocked or building (#ui-board-control).
 *  Archiving a building ticket ends its build and keeps its branch. A merging or done ticket
 *  is not archived. */
export function canArchive(t: Ticket): boolean {
  return !t.archived && (t.column === 'ready' || t.column === 'blocked' || t.column === 'building')
}

/**
 * An agent's move between blocked and ready (#ui-board-control). The agent always states
 * the blocking reason or the resolution, so a move without one is refused.
 */
export function agentMove(t: Ticket, to: Column, reason: string | undefined): { ok: true } | { ok: false; why: string } {
  if (t.archived) return { ok: false, why: 'an archived ticket does not move; restore it first' }
  if (to !== 'blocked' && to !== 'ready') return { ok: false, why: `an agent moves a ticket only to blocked or ready, not ${to}` }
  if (t.column !== 'blocked' && t.column !== 'ready') {
    return { ok: false, why: `${t.id} is in ${t.column}; only the merge loop moves it from there` }
  }
  if (t.column === to) return { ok: false, why: `${t.id} is already in ${to}` }
  // #plan-ticket-watch: only a plan that keeps the ticket clears a cited-card mark.
  if (to === 'ready' && t.heldBy === CITED_CHANGED)
    return { ok: false, why: `${t.id} is marked: a cited card changed. Only a plan that keeps the ticket clears the mark` }
  if (!reason?.trim()) return { ok: false, why: 'a move between blocked and ready needs --reason' }
  return { ok: true }
}

/** The new order of the ready column must name every ready ticket exactly once. */
export function checkReorder(board: Board, ids: string[]): { ok: true } | { ok: false; why: string } {
  const ready = columns(board).ready.map((t) => t.id)
  if (ids.length !== ready.length || new Set(ids).size !== ids.length || !ids.every((id) => ready.includes(id))) {
    return { ok: false, why: `the new order must list exactly the ready tickets: ${ready.join(', ') || '(none)'}` }
  }
  return { ok: true }
}

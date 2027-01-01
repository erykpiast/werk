/**
 * The builder loop for one ticket, started only by the merge loop of a run (#build-run-only).
 * See #build-ticket.
 *
 * One ticket, one worktree, fresh passes (#build-stateless):
 *
 *   1. Implement. A fresh builder agent gets the brief and the last failure, nothing else.
 *   2. Check. The ticket's checks run, one command each, exit code only (#pipe-check-layers).
 *   3. The gates: the grader (#pipe-grader), then the quality review (#pipe-review).
 *
 * A fail at any step starts a new pass at step 1, with the failure in its brief. The retry cap
 * stops the loop. Only a pass whose failure record blames the ticket's code counts; a looping
 * pass counts, a silenced or dead pass is free, and six free passes end one build
 * (#build-retry-cap). A session that goes silent is cancelled by the overseer and the next pass
 * is told why (#build-overseer-silence).
 *
 * A merge of the main line that git cannot finish goes to a resolve session first, inside the
 * pass (#build-conflict-agent, conflict.ts). The builder gets only what that session cannot settle.
 *
 * Before any code, the command appends a card obligation to the board (#build-card-obligation).
 * The ticket's state goes to the board (src/board.ts): started, one event per pass, ended, and
 * a move to merging on green. The merge itself belongs to the merge loop (#build-merge).
 *
 * The base is the tip of the main line, the branch `main`, never a snapshot of a working tree:
 * tickets build from and merge onto the main line, with no integration branch of their own
 * (#build-merge, #werk-base-branch). Without that branch the build refuses. The ticket's own
 * branch `werk-build/<loop run>` is kept after the run; its worktree is not.
 *
 * The main line, the worktree and the branch belong to the target repository; the ticket
 * text, the board and the logs to the map's (#build-target).
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { appendBoard, foldBoard, readBoard } from './board.ts'
import type { BuildEnd } from './board.ts'
import { readEvents } from './log.ts'
import { paths } from './project.ts'
import { decisionTrigger, firstDecision, personGaps, proposalsOf } from './decision-pass.ts'
import { fold } from './fold.ts'
import { citePrints } from './ticket-watch.ts'
import {
  asksCause,
  BUILD_COMMAND,
  buildPrompt,
  causeNamed,
  gateOf,
  rejectedOf,
  REPORT_ENV,
  REPORT_FILE,
  softOrderSection,
  storyLines,
} from './build-prompt.ts'
import { leftoverMessage, porcelainPaths, tipInMessage, type PassEnd } from './commit-message.ts'
import type { Failure, GateDetail, NamedCause } from './build-prompt.ts'
import { appendPipeline, foldPasses, NO_USAGE, readPipeline } from './pipeline.ts'
import type { BuildStepEnded, StepKind, StepRef } from './pipeline.ts'
import { addAll, CHECK_TIMEOUT_MS, checkSilenceMs, decidedClosure, installDependencies, runCheck, tail, testLimitMs } from './loop.ts'
import type { CheckResult } from './loop.ts'
import { deferrable, grader, recordedCards, type GradeLine } from './grade.ts'
import { fileGapFollowUp } from './follow-up.ts'
import { parseSteps } from './heldout-text.ts'
import { GitFailure, MAIN_LINE, mainLineTip } from './merge.ts'
import { affectedEnv } from './rubric.ts'
import { runGit, runHeadless } from './prototype.ts'
import { reap } from './reap.ts'
import { sessionWerk } from './session-werk.ts'
import { resolveConflict, RESOLVER_TOOLS, type ResolveRecord, type Resume } from './conflict.ts'
import { pipelineStamp, WERK_ROOT } from './stamp.ts'
import {
  classify,
  envSignature,
  gradeOf,
  greenSteps,
  moneyLines,
  nextRung,
  redSteps,
  redTestsIn,
  checkFailure,
  stepRows,
  withoutLines,
} from './failure-record.ts'
import type { FailureRecord, Rung } from './failure-record.ts'
import { baseRedTests, noteRedTests, recurring } from './check-baseline.ts'
import { isTransientGit } from './git-transient.ts'
import { arbitrate } from './arbiter.ts'
import { decisionsSection, isStepQuestion, nextDecisionId } from './decisions.ts'
import type { AgentDecision } from './decisions.ts'
import { finalReview } from './review.ts'
import { checkRuns, flakyRunFiles, historySection } from './pass-history.ts'
import type { HistoryPass, RunFolder } from './pass-history.ts'
import { freshShotsDir, SHOTS_ENV, visualJudge } from './visual.ts'
import { freshReportDir } from './build-report.ts'
import { globalCards } from './visual-parse.ts'
import type { HeadlessResult, InflightWatch, OnAsk } from './prototype.ts'
import { classifyAsk, classifyProgress, describeToolUse } from './overseer.ts'
import { waitQuiet } from './load.ts'
import { fileConnection, type ConnectionPort } from './connection.ts'
import { isConnectionError } from './connection-text.ts'
import { actedOn, changedRanges, reviewFindingsIn } from './review-waste.ts'
import { slowTestsIn } from './test-runs.ts'
import { lastCheckTimes } from './run-state.ts'
import { mapIndex } from './search.ts'
import { stageChecks } from './rubric.ts'
import { parseTicket, ticketChecks } from './ticket.ts'
import type { ParsedTicket } from './ticket.ts'
import type { Graph, GraphNode } from './types.ts'
import type { AgentRole } from './instructions.ts'
import { journal, safeAppend, withTags } from './journal.ts'

export { buildPrompt, rejectedOf, renderFailure, storyLines, type Failure } from './build-prompt.ts'

/** What only a builder session gets from the overseer: the asks (#build-overseer). The
 *  progress classifier and the in-flight probe watch every session (#build-overseer). */
/** `instructions`: the session writes to the map, so it reads the werk agent instructions
 *  (#agents-instructions). The builder does; the grader and the reviewers only judge. */
/** `role`: the job of the session, in its environment (#how-agent-role). `onlyTools`:
 *  the tool list is the whole tool set, and nothing can ask for more (#pipe-judge-read-only).
 *  `dirs`: folders outside the worktree that the session may read, such as screenshots. `env`:
 *  settings the session's processes get, such as its report folder (#build-report-local). */
export type SessionExtra = {
  role: AgentRole
  signal?: AbortSignal
  onAsk?: OnAsk
  instructions?: boolean
  onlyTools?: boolean
  dirs?: string[]
  env?: Record<string, string>
  /** An earlier session that this one continues. */
  resume?: Resume
  /** The slash command that runs on the prompt (runHeadless). */
  command?: string
}

/** One headless session inside a build. Its events go to their own file and to the live file. */
export type Session = (name: string, prompt: string, tools: string[], extra: SessionExtra) => Promise<HeadlessResult>

/** The overseer beyond the silence rule (#build-overseer). Every limit is a parameter. */
export type OverseerOptions = {
  /** Answer permission asks with a classifier (#build-overseer-asks). */
  asks?: boolean
  /** How often the progress classifier runs during each session (#build-overseer-loop). */
  progressMs?: number
  /** The wait for one classifier verdict. */
  classifyTimeoutMs: number
  /** How a running tool call is told working from frozen (#build-overseer-inflight). */
  inflight?: InflightWatch
}

export type GateContext = {
  worktree: string
  base: string
  ticket: ParsedTicket
  /** The spec lines of the stories the ticket delivers: in scope for the grader's scope line
   *  (#pipe-grader). */
  stories: string[]
  /** The decided, not-stale cards of the ticket's depends_on closure: the set the builder
   *  read, and the set the grader scores — #pipe-grader. */
  judged: GraphNode[]
  /** The cards the pass named when it recorded "no new decision". Set only when the build's
   *  obligation holds such a record: the grader then checks the diff against them (#build-card-obligation). */
  followed?: GraphNode[]
  /** The last failed grade of this build: the grader checks those gaps and regressions only
   *  (#pipe-grader-converge). */
  earlier?: GradeLine[]
  /** The decisions agents made earlier in this run, as a section of the prompt
   *  (#build-agent-decisions). The judge holds the diff to them as to decided cards. */
  decisions?: string
  /** The soft orders the ticket is in (#plan-tickets-review-order): the grader's scope line
   *  counts the work they ask for. */
  order?: string
  /** The folder this pass's checks wrote their screenshots to (#pipe-visual-shots). */
  shots?: string
  /** The report folder of the last pass that wrote one, for the judge of a red held-out step
   *  (#val-heldout-own-leaves). */
  report?: string
  /** The UI principles card and its subtree, read on every ticket (#pipe-visual-global). */
  principles?: GraphNode[]
  pass: number
  session: Session
}
/** A step that runs beside the checks that run the code (#build-stages). `record` goes into the pass record whether it passed or not. */
export type GateOutcome = {
  failure?: Failure
  record: Record<string, unknown>
  /** A last step the build runs once, after every other step of the pass passed, before the
   *  candidate goes to the merge queue. Its outcome replaces this one's in the pass record
   *  (#val-heldout-notrun-before-merge). */
  beforeMerge?: () => Promise<GateOutcome>
}
export type Gate = (ctx: GateContext) => Promise<GateOutcome>

/** What a pass ends with, in its pass-ended event in the pipeline log (#ms-store). */
export type PassRecord = {
  /** Why this pass was a decision pass (#build-missing-decision). */
  decision?: string
  turns?: number
  agentError?: string
  silent?: boolean
  commit?: string
  checks: Array<Omit<CheckResult, 'tail' | 'output'>>
  green: boolean
  failure?: Failure['kind']
  /** Which gate failed the pass (#ms-fail). */
  gate?: GateDetail
  /** The cards whose small gaps this last pass merged with, for a follow-up (#build-grade-defer). */
  deferred?: string[]
  /** Each check that was red, then green when it ran again on the same commit. Its rerun is
   *  its verdict, so it does not fail the pass (#ms-fail-cause). */
  flakyChecks?: string[]
  /** The red tests of the first run of each flaky check, for the history later passes read. */
  flakyTests?: string[]
  /** Each of the ticket's own held-out steps that was red, then green when its test ran once
   *  more on the same candidate. The second run is its verdict (#val-heldout-own-rerun). */
  flakySteps?: string[]
  /** Each of the ticket's own held-out steps still not run after its extra try before the merge.
   *  It does not hold the merge, and the run digest lists it (#val-heldout-notrun-before-merge). */
  notRunSteps?: string[]
  /** Passing tests that used over a third of their time limit alone (#ms-test-runs-slow). */
  slowTests?: string[]
  /** The red check could not judge the code, and why (#ms-fail-cause). */
  infra?: string
  /** The resolve session of this pass, when the merge of the main line conflicted (#build-conflict-agent). */
  resolve?: ResolveRecord
  /** The cause this pass named for the failure before it: the last pass, or a red merge on
   *  the first pass of a sent-back ticket (#ms-fail-cause). */
  causeOfLast?: { cause: NamedCause; why: string }
  /** On a first pass only: the gate of the failure the build started with (#build-merge). */
  gateOfLast?: GateDetail
  /** This failed pass ended on a spec gap, and it does not count against the cap. `freed`: the
   *  pass before it did, as this pass named its cause (#build-retry-cap). */
  free?: boolean
  freed?: number
  /** Why this failed pass does not count against the cap, when it is not a spec gap: a clash with
   *  the main line, or a check that could not judge the code (#build-retry-cap). */
  uncounted?: 'conflict' | 'infra'
  [gate: string]: unknown
}

export type BuildOptions = {
  cap: number
  passTimeoutMs: number
  /** #build-overseer-silence: no event for this long cancels a session. */
  silenceMs: number
  checkTimeoutMs?: number
  loopRun?: string
  logPath?: string
  boardPath?: string
  pipelinePath?: string
  signal?: AbortSignal
  /** How often the builder loop reads the board for an archive of its own ticket, in ms. */
  pollMs?: number
  /** The steps beside the stage-two checks, in order. */
  gates?: Gate[]
  /** The steps that read a candidate once its checks and gates pass (#build-review-final). */
  finalGates?: Gate[]
  /** #val-heldout-own: the ticket's own held-out steps, run on every candidate that passes its
   *  checks and its grader, before the final review. The merge loop sets it. */
  stepsGate?: Gate
  /** The branch the build starts from. MAIN_LINE unless a test sets another. */
  mainLine?: string
  /** The target repository: its main line, its worktrees, its checks (#build-target). The
   *  ticket, the board, the log and the session files stay in `cwd`, the map's repository.
   *  `cwd` when not given. */
  repo?: string
  /** Start the ticket branch here instead of at the main line: the work of an earlier build
   *  that the merge queue sent back (#build-merge). Used only if it is on top of the main line. */
  startFrom?: string
  /** After a conflict: start the ticket branch at this earlier branch and merge the main line's
   *  tip into it, so the first pass resolves the conflict instead of building again
   *  (#build-conflict). Falls back to a fresh start when git cannot begin the merge. */
  resolveFrom?: string
  /** The failure the first pass is told about: a red merge sends one back (#build-merge). */
  lastFailure?: Failure
  overseer?: OverseerOptions
  /** #build-offline: the status of the connection to the model provider. The status file of the
   *  project when not given. */
  connection?: ConnectionPort
  /** #build-budget-money-hard: the money one ticket may spend across its builds. Ten times the
   *  median green ticket when not given. */
  moneyCeilingUsd?: number
}

export type BuildResult = {
  ticket: string
  result: BuildEnd | 'refused'
  loopRun?: string
  obligation?: string
  base?: string
  branch?: string
  passes: number
  costUsd: number
  /** The pipeline log that holds every step of this build (#ms-store). */
  pipeline?: string
  error?: string
  /** #build-watchdog: the build ended on failures outside the ticket, not on its own code:
   *  `passes` when it spent its free passes, `git` when git failed under load. */
  outside?: 'passes' | 'git'
  /** Why the build ended where it did, in words: the budget it used up, or the question it met. */
  detail?: string
}

/** The steps beside the stage-two checks: the one judge of every pass (#build-stages,
 *  #build-review-final). */
export const DEFAULT_GATES: Gate[] = [grader]
/** #build-review-final: the steps that read a candidate once its checks and grader pass. The
 *  visual judge reads only a candidate the code review passed (#pipe-visual-review). */
export const FINAL_GATES: Gate[] = [finalReview, visualJudge]
/** #build-review-final: the final reviews one build may run. Past them, a green pass is green. */
const MAX_FINAL_REVIEWS = 2

// Skill and Agent: /implement calls /tdd and /code-review, and the review runs sub-agents.
// #build-overseer-asks: the edit tools, make and git, and nothing else. /implement calls
// /tdd and /code-review (Skill), and the review runs sub-agents (Agent).
const BUILDER_TOOLS = ['Read', 'Grep', 'Glob', 'Write', 'Edit', 'Bash(make:*)', 'Bash(git:*)', 'Skill', 'Agent']

/** Read the ticket off the board and say why it cannot build, if it cannot. */
function readTicket(
  cwd: string,
  id: string,
  boardPath: string,
): { ticket: ParsedTicket; run: string; column: string; followUpOf?: string; redMain?: true } | string {
  const t = foldBoard(readBoard(boardPath)).tickets.get(id)
  if (!t) return `no ticket "${id}" on the board`
  if (t.archived) return `ticket "${id}" is archived`
  if (t.openBlockers.length > 0) return `ticket "${id}" is blocked by ${t.openBlockers.join(', ')}`
  if (t.column !== 'ready' && t.column !== 'building') return `ticket "${id}" is in ${t.column}, not ready or building`
  const file = join(cwd, t.file)
  if (!existsSync(file)) return `no ticket file at ${t.file}`
  const ticket = parseTicket(t.file.split('/').pop()!, readFileSync(file, 'utf8'))
  if (!ticket) return `${t.file} has no title line`
  return { ticket, run: t.run, column: t.column, followUpOf: t.followUpOf, redMain: t.redMain }
}

/**
 * #build-archive-ends: the builder loop reads the board about once a second
 * while it runs. When it finds its own ticket archived it stops the agent of the pass, and the
 * build ends with nothing committed, no checks and no retry. The archive reaches the build
 * this way, with no second process that has to notice it.
 */
export async function build(cwd: string, g: Graph, id: string, opts: BuildOptions): Promise<BuildResult> {
  const boardPath = opts.boardPath ?? paths.board
  const archived = () => foldBoard(readBoard(boardPath)).tickets.get(id)?.archived === true
  const archive = new AbortController()
  const signal = opts.signal ? AbortSignal.any([opts.signal, archive.signal]) : archive.signal
  const poll = setInterval(() => {
    if (archived()) archive.abort()
  }, opts.pollMs ?? 1000)
  try {
    return await buildLoop(cwd, g, id, { ...opts, signal }, archived)
  } finally {
    clearInterval(poll)
  }
}

async function buildLoop(cwd: string, g: Graph, id: string, opts: BuildOptions, archived: () => boolean): Promise<BuildResult> {
  const boardPath = opts.boardPath ?? paths.board
  const logPath = resolve(opts.logPath ?? paths.log)
  const read = readTicket(cwd, id, boardPath)
  if (typeof read === 'string') return { ticket: id, result: 'refused', passes: 0, costUsd: 0, error: read }
  const { ticket, run } = read
  const repo = opts.repo ?? cwd
  // #werk-base-branch: no main line, no base to build on.
  let base: string
  try {
    base = await mainLineTip(repo, opts.mainLine ?? MAIN_LINE)
  } catch (e) {
    return {
      ticket: id,
      result: 'refused',
      passes: 0,
      costUsd: 0,
      error: e instanceof Error ? e.message : String(e),
      ...(e instanceof GitFailure ? { outside: 'git' as const } : {}),
    }
  }

  const loopRun = opts.loopRun ?? `${id.replace(/[^A-Za-z0-9_.-]+/g, '-')}-${Date.now()}`
  const runsDir = join(cwd, '.werk', 'runs')
  const sessionDir = join(runsDir, loopRun)
  const pipeline = resolve(opts.pipelinePath ?? paths.pipeline)
  const live = join(sessionDir, 'live.jsonl')
  mkdirSync(sessionDir, { recursive: true })
  const result: BuildResult = { ticket: id, result: 'error', loopRun, base, passes: 0, costUsd: 0, pipeline }
  const board = <T extends Parameters<typeof appendBoard>[0]>(type: T, payload: Parameters<typeof appendBoard<T>>[1]) =>
    appendBoard(type, payload, { path: boardPath })
  /** #prin-log: the steps with no end yet, so a stop or an error ends each of them. */
  const openSteps = new Map<string, { step: StepKind; since: number; pass?: number; name?: string }>()
  const stepKey = (step: StepKind, o: { pass?: number; name?: string }) => `${step} ${o.pass ?? ''} ${o.name ?? ''}`
  /** #ms-store: every step writes a started and an ended event. */
  const started = (step: StepKind, o: { pass?: number; name?: string; cap?: number; file?: string } = {}) => {
    appendPipeline('step.started', { build: loopRun, ticket: id, step, ...o }, { path: pipeline })
    const since = Date.now()
    openSteps.set(stepKey(step, o), { step, since, pass: o.pass, name: o.name })
    return since
  }
  const ended = (
    step: StepKind,
    since: number,
    o: Omit<BuildStepEnded, Exclude<keyof StepRef, 'file'> | 'ms'> & { pass?: number; name?: string },
  ) => {
    openSteps.delete(stepKey(step, o))
    return appendPipeline('step.ended', { build: loopRun, ticket: id, step, ms: Date.now() - since, ...o }, { path: pipeline })
  }
  /** #ms-store-detail: a check's whole output goes to a file beside the log; the event names it. */
  const checkStep = async (worktree: string, cmd: string, pass: number, file: string, shots: string, rerun?: boolean) => {
    const since = started('check', { pass, name: cmd })
    const c = await withTags({ ticket: id, loopRun, pass }, () =>
      runCheck(worktree, cmd, opts.checkTimeoutMs ?? CHECK_TIMEOUT_MS, opts.signal, { [SHOTS_ENV]: shots, ...changeSet() }),
    )
    const path = join(sessionDir, file)
    writeFileSync(path, c.output ?? c.tail)
    ended('check', since, {
      pass,
      name: cmd,
      result: c.ok ? 'ok' : 'red',
      code: c.code,
      file: relative(cwd, path),
      ...(rerun ? { rerun } : {}),
      // #build-run-monitor: what the monitor reads about a check.
      ...(c.limit ? { limit: true as const } : {}),
      ...(c.silent ? { silent: true as const } : {}),
      ...(c.left ? { left: c.left } : {}),
    })
    return { ...c, file: relative(cwd, path) }
  }
  let currentPass = 0
  /** #pipe-affected-tests: what the checks and the builder get about the work's change set: the
   *  commit of the main line that the branch builds on, read at each use, because a tip merged
   *  in moves it. A ticket that repairs a red main line gets none, so every test runs. */
  const changeSet = (): Record<string, string> => (read.redMain ? {} : affectedEnv(base))

  // #build-card-obligation: the obligation is data on the board before any code is written, so
  // no map write in the middle of a run reaches the ticket watch or the accept queue.
  const obligation = `build-${loopRun}`
  board('ticket.obligation', { id, obligation, cites: ticket.cites })
  result.obligation = obligation

  if (read.column !== 'building') board('ticket.moved', { id, to: 'building' })
  // #pipe-stamp: the pipeline code that runs this build.
  const stamp = await pipelineStamp(WERK_ROOT, join(cwd, '.werk', 'stamps'))
  board('ticket.build.started', {
    id,
    loopRun,
    log: relative(cwd, live),
    // #pipe-builder-running-loop: the loop starts, watches and stops the session, so its
    // process is the one the board checks.
    pid: process.pid,
    ...(stamp ? { stamp } : {}),
  })
  const buildSince = started('build', { cap: opts.cap })

  const specPath = join(cwd, '.werk', 'specs', `${run}.md`)
  const stories = existsSync(specPath) ? storyLines(readFileSync(specPath, 'utf8'), ticket.stories) : []
  const brief = {
    ticket,
    stories,
    cards: decidedClosure(g, ticket.cites),
    rejected: rejectedOf(g, ticket.cites),
    index: mapIndex(g),
    checks: ticketChecks(ticket),
    cap: opts.cap,
    obligation,
  }

  /** #pipe-visual-global: the UI principles reach the visual judge whatever the ticket cites. */
  const principles = globalCards(g)

  /** #pipe-grader: a follow-up ticket has no spec story, and its criteria name each
   *  held-out scenario by title only. Its stories for the grader are the scenarios in full. */
  const gateStories = read.followUpOf && stories.length === 0 ? parseSteps(ticket.whatToBuild) : stories

  /** The cards this ticket's builds proposed so far, read from the log as it is now: a pass
   *  proposes while it runs (#build-missing-decision). */
  const proposalsNow = () => proposalsOf(fold(readEvents(logPath)), foldBoard(readBoard(boardPath)).tickets.get(id))
  /** The decided cards that the build's "no new decision" record names, read from the board
   *  and the log as they are now. Undefined while the obligation has no record. #werk-cli-followed */
  const followedNow = (): GraphNode[] | undefined => {
    const names = foldBoard(readBoard(boardPath))
      .tickets.get(id)
      ?.obligations.find((o) => o.id === obligation)?.followed
    if (!names) return undefined
    const g = fold(readEvents(logPath))
    return names.flatMap((n) => {
      const card = g.nodes.get(n)
      return card && !card.proposed && card.status === 'decided' ? [card] : []
    })
  }

  /** #plan-tickets-review-order: read at each use, because a ticket beside this one can merge
   *  while this one builds. */
  const softOrder = () => softOrderSection(id, foldBoard(readBoard(boardPath)).tickets)

  /** #build-agent-decisions: every decision the agents of this ticket's run made so far, read
   *  from the board as it is now, so a decision of one ticket binds the next. */
  const runDecisions = (): AgentDecision[] =>
    [...foldBoard(readBoard(boardPath)).tickets.values()]
      .filter((t) => t.run === run)
      .flatMap((t) => t.decisions)
      // #val-heldout-own-leaves: a question on a held-out step has no answer to hold to.
      .filter((d) => !isStepQuestion(d))
      .sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''))
  /** #build-arbiter: answer each gap the grader says needs a decision, and record the answer
   *  on the board. Returns the question no option could answer, if one could not. */
  const arbitrateGaps = async (gaps: string[], pass: number): Promise<string | undefined> => {
    for (const [i, gap] of gaps.entries()) {
      const made = foldBoard(readBoard(boardPath)).tickets.get(id)?.decisions ?? []
      const r = await arbitrate(session, `arbiter-${pass}-${i + 1}`, {
        question: gap,
        source: 'grader',
        ticket,
        cards: brief.cards,
        made: runDecisions(),
      })
      const { fallback, ...ruling } = r
      // #build-arbiter-unreadable: no readable answer twice is no decision; the next pass is a
      // decision pass for this gap, and the ticket does not park on it.
      if (fallback) {
        console.error('  arbiter: no readable answer; the next pass decides')
        continue
      }
      board('ticket.decision', { id, decision: nextDecisionId(made), ...ruling, by: 'arbiter', source: 'grader', pass })
      console.error(`  arbiter: ${ruling.blocking ? 'cannot answer' : ruling.rule}`)
      if (ruling.blocking) return gap
    }
    return undefined
  }

  /** #build-dispute: the grade lines the arbiter waived for this ticket, in any build. */
  const waivedNow = () => new Set((foldBoard(readBoard(boardPath)).tickets.get(id)?.decisions ?? []).flatMap((d) => d.waives ?? []))
  /** #build-dispute: when the builder calls a grader finding wrong and the grader holds the
   *  same line again, the arbiter rules on it. Returns the lines it waived. */
  const settleDispute = async (
    failure: Failure,
    before: Failure | undefined,
    why: string,
    pass: number,
    disputed?: string[],
  ): Promise<string[]> => {
    const now = gradeOf(failure)
    const was = gradeOf(before)
    // #build-dispute-builder-names-cause-last: only the grader lines the builder disputes.
    const again = (now?.lines ?? []).filter(
      (l) => was?.lines.some((b) => b.card === l.card) && (!disputed?.length || disputed.includes(l.card)),
    )
    if (!again.length) return []
    const keep = 'The finding stands: the builder changes the code'
    const waive = 'Waive the finding: the code is right for this ticket'
    const question = `The grader failed ${again.map((l) => `${l.card} (${l.gap})`).join('; ')}. The builder answered that the finding is wrong: ${why || 'no reason given'}. Is the finding right?`
    const made = foldBoard(readBoard(boardPath)).tickets.get(id)?.decisions ?? []
    const { fallback: _f, ...r } = await arbitrate(session, `arbiter-${pass}-dispute`, {
      question,
      source: 'dispute',
      ticket,
      cards: brief.cards,
      made: runDecisions(),
      options: [
        { label: keep, why: 'the grader read the cards right' },
        { label: waive, why: 'the builder read the cards right' },
      ],
    })
    const waived = r.chosen === waive ? again.map((l) => l.card) : []
    board('ticket.decision', {
      id,
      decision: nextDecisionId(made),
      ...r,
      by: 'arbiter',
      source: 'dispute',
      pass,
      ...(waived.length ? { waives: waived } : {}),
    })
    console.error(`  arbiter on a dispute: ${waived.length ? `waived ${waived.join(', ')}` : 'the finding stands'}`)
    return waived
  }

  // A fresh directory per build: two repositories may use the same loop run name.
  const worktree = mkdtempSync(join(tmpdir(), `werk-build-wt-${loopRun}-`))
  const branch = `werk-build/${loopRun}`
  /** The overseer around every session of a pass — the builder, the grader, each reviewer
   *  (#build-overseer: it watches every running agent session). The asks classifier goes to the
   *  builder only (#build-overseer). */
  const ov = opts.overseer
  const ticketBrief = `${ticket.title}\n\n${ticket.whatToBuild}\n\nAcceptance criteria:\n${ticket.acceptance.map((a) => `- ${a}`).join('\n')}`
  /** #ms-cost: each overseer call is a session step of the pass it watches, with its cost. The
   *  step's name gives the overseer its own stage. */
  let overseerCalls = 0
  const record = async (file: string, call: () => Promise<HeadlessResult>) => {
    const pass = currentPass
    const name = `overseer-${++overseerCalls}`
    const since = started('session', { pass, name, file: relative(cwd, file) })
    const out = await call()
    ended('session', since, {
      pass,
      name,
      result: out.stopped ? 'stopped' : out.silent ? 'silent' : out.error ? 'error' : 'ok',
      costUsd: out.costUsd ?? NO_USAGE.costUsd,
      tokens: out.tokens ?? NO_USAGE.tokens,
      ...(out.subagents !== undefined ? { responses: out.responses, subagents: out.subagents } : {}),
      ...(out.turns !== undefined ? { turns: out.turns } : {}),
      ...(out.error ? { error: out.error } : {}),
      file: relative(cwd, file),
    })
    return out
  }
  const classifyOpts = { timeoutMs: ov?.classifyTimeoutMs ?? 60_000, sessionDir, signal: opts.signal, record }
  let asked = 0
  const onAsk: OnAsk | undefined = ov?.asks
    ? async ({ tool, input }) => {
        const v = await classifyAsk({ ...classifyOpts, brief: ticketBrief, tool, input, name: `ask-${++asked}` })
        result.costUsd += v.costUsd
        return { allow: v.allow, message: v.comment }
      }
    : undefined
  /** #build-overseer: an overseer act outside runHeadless is a werk_overseer line in the
   *  session's own log and in the live log, the same as one inside it. */
  const overseerLine = (name: string, event: object) => {
    const e = { type: 'werk_overseer', at: new Date().toISOString(), ...event }
    safeAppend(join(sessionDir, `${name}.jsonl`), JSON.stringify(e) + '\n')
    safeAppend(live, JSON.stringify({ ...e, werk_session: name }) + '\n')
    journal('overseer', { session: name, ...event })
  }
  /** The first looping verdict of the current pass, from any of its sessions. */
  let looping: string | undefined
  /** The progress classifier around one session: it cancels a looping session. `done()` gives
   *  its reason. */
  const watch = (name: string, outer?: AbortSignal) => {
    const ctl = new AbortController()
    const calls: string[] = []
    let verdict: string | undefined
    /** The reason of the last "not looping" verdict (#build-overseer-loop). */
    let moving: string | undefined
    let judging = false
    let n = 0
    const timer = ov?.progressMs
      ? setInterval(async () => {
          if (judging || verdict !== undefined || calls.length === 0) return
          judging = true
          try {
            // #build-overseer-loop: only the calls since the last verdict.
            const v = await classifyProgress({
              ...classifyOpts,
              brief: ticketBrief,
              calls: calls.splice(0),
              session: name,
              name: `progress-${name}-${++n}`,
            })
            result.costUsd += v.costUsd
            if (verdict !== undefined) return
            overseerLine(name, {
              kind: 'progress',
              looping: v.looping,
              reason: v.reason,
              ...(v.looping ? { act: 'cancel the session' } : {}),
            })
            if (v.looping) {
              verdict = v.reason
              ctl.abort()
            } else moving = v.reason
          } finally {
            judging = false
          }
        }, ov.progressMs)
      : undefined
    return {
      signal: outer ? AbortSignal.any([outer, ctl.signal]) : ctl.signal,
      moreTime: () => moving,
      onEvent: (e: any) => {
        if (e?.type === 'assistant' && Array.isArray(e.message?.content)) {
          for (const c of e.message.content) if (c?.type === 'tool_use') calls.push(describeToolUse(c))
        }
      },
      done: () => {
        if (timer) clearInterval(timer)
        return verdict
      },
    }
  }
  const connection = opts.connection ?? fileConnection()
  const runSession: Session = async (name, prompt, tools, extra) => {
    const w = watch(name, extra.signal ?? opts.signal)
    const pass = currentPass
    const transcript = join(sessionDir, `${name}.jsonl`)
    const since = started('session', { pass, name, file: relative(cwd, transcript) })
    // The transcript does not hold the prompt, so a pass could not be read back without it.
    writeFileSync(join(sessionDir, `${name}.prompt.md`), extra.command ? `${prompt}\n\n${extra.command}\n` : prompt)
    // #build-session-werk: the session's own werk command names the map and a copy of the board.
    // When it ends, its decisions and causes for this ticket move to the board (#build-session-board).
    const werk = sessionWerk({ log: logPath, board: resolve(boardPath), ticket: id })
    const out = await runHeadless(worktree, prompt, {
      timeoutMs: opts.passTimeoutMs,
      silenceMs: opts.silenceMs,
      signal: w.signal,
      tools,
      role: extra.role,
      onlyTools: extra.onlyTools,
      extraArgs: [...(extra.resume ? ['--resume', extra.resume.id] : []), ...(extra.dirs?.length ? ['--add-dir', ...extra.dirs] : [])],
      ...(extra.env ? { env: extra.env } : {}),
      logPath: transcript,
      werk: { bin: werk.bin, log: logPath },
      onAsk: extra.onAsk,
      command: extra.command,
      instructions: extra.instructions,
      // #build-agent-reap: the builder and the resolver are alone in the worktree; the judges
      // share it.
      ownTree: extra.role === 'builder' || extra.role === 'resolver',
      connection,
      inflight: ov?.inflight,
      moreTime: w.moreTime,
      onEvent: (e) => {
        // #pipe-builder-running: each line of the session log carries its time. An agent
        // message brings its own; a session event or a result gets the time it arrived.
        const at = (e?.timestamp ?? e?.at) ? {} : { at: new Date().toISOString() }
        safeAppend(live, JSON.stringify({ ...e, ...at, werk_session: name }) + '\n')
        w.onEvent(e)
      },
    }).finally(() => {
      werk.merge()
      werk.dispose()
    })
    const why = w.done()
    if (why !== undefined && looping === undefined) looping = why
    // A continued session reports the cost of the earlier one too.
    if (extra.resume && out.costUsd !== undefined) out.costUsd = Math.max(0, out.costUsd - extra.resume.costUsd)
    // #build-offline: a session that ended on a connection error, or went silent, is offline when
    // the status of the connection says it was down.
    if (!out.stopped && why === undefined && (out.silent || isConnectionError(out.error))) {
      const down = await connection.confirm(Date.now(), extra.signal ?? opts.signal)
      if (down !== undefined) out.offline = down
    }
    // Every session costs: the builder, the grader and each reviewer.
    result.costUsd += out.costUsd ?? 0
    const how = out.stopped
      ? 'stopped'
      : out.offline
        ? 'offline'
        : out.silent
          ? 'silent'
          : why !== undefined
            ? 'looping'
            : out.error
              ? 'error'
              : 'ok'
    ended('session', since, {
      pass,
      name,
      result: how,
      ...(how === 'stopped' && archived() ? { archived: true as const } : {}),
      costUsd: out.costUsd ?? NO_USAGE.costUsd,
      tokens: out.tokens ?? NO_USAGE.tokens,
      ...(out.subagents !== undefined ? { responses: out.responses, subagents: out.subagents } : {}),
      ...(out.turns !== undefined ? { turns: out.turns } : {}),
      ...(out.error ? { error: out.error } : {}),
      file: relative(cwd, transcript),
    })
    return out
  }
  /** #build-offline: a judge's session that the connection cut off runs again once the connection
   *  is back, as a fresh session, so the pass is not lost. A builder session is not run again
   *  here: its pass ends offline, and the next pass starts from the commit that closed it. */
  const session: Session = async (name, prompt, tools, extra) => {
    const tagged = (n: string) =>
      withTags({ ticket: id, loopRun, pass: currentPass, session: n }, () => runSession(n, prompt, tools, extra))
    let out = await tagged(name)
    for (let again = 1; out.offline && extra.role !== 'builder'; again++) {
      console.error(`  ${name}: the connection was down (${out.offline}); it runs again when the connection is back`)
      out = await tagged(`${name}-again${again}`)
    }
    return out
  }

  let end: BuildEnd = 'cap'
  let detail: string | undefined
  /** #build-grade-defer: the small gaps the last pass merged with, for a follow-up. */
  let deferred: GradeLine[] | undefined
  try {
    // #build-merge: a ticket sent back by the merge queue keeps its earlier work, if that
    // work still sits on top of the main line.
    let resumed = !!opts.startFrom && (await runGit(repo, ['merge-base', '--is-ancestor', base, opts.startFrom])).code === 0
    let lastFailure: Failure | undefined = opts.lastFailure
    /** The commit the last pass ended on: the next pass's changes are read against it. */
    let prevCommit: string | undefined
    /** #build-report: the report folder of the last pass that wrote a report. */
    let lastReport: string | undefined
    // #build-conflict: after a conflict, the earlier work stays and the tip is
    // merged into it. The merge is left open on a conflict; the pass's commit closes it.
    const resolving = opts.resolveFrom ? await resolveOnto(repo, worktree, branch, opts.resolveFrom, base, id, ticket.title) : undefined
    if (resolving) {
      resumed = true
      if (lastFailure?.kind === 'merge') lastFailure = { ...lastFailure, resolving }
    } else {
      const add = await runGit(repo, ['worktree', 'add', '-b', branch, worktree, resumed ? opts.startFrom! : base])
      if (add.code !== 0) throw new Error(`git worktree add failed: ${add.stderr.trim()}`)
    }
    result.branch = branch
    /** #build-tree-install: the manifest and lockfile the worktree's dependencies came from. A
     *  pass whose tree holds others installs again before its checks. */
    let installedFrom: string | undefined
    const install = async (): Promise<string | undefined> => {
      const from = manifests(worktree)
      if (from === installedFrom) return undefined
      const failed = await installDependencies(worktree, opts.signal)
      if (!failed) installedFrom = from
      return failed
    }
    // #build-conflict: a merge left open can hold conflict markers in the manifest,
    // so the install waits until the builder has resolved it. A merged tree that does not
    // install is what the merge queue refused: the builder gets it, and the pass's install
    // judges its work.
    if (!resolving?.length) {
      const failed = await install()
      if (failed && !resolving) throw new Error(failed)
    }

    /** The files whose conflicts a resolve session settled in this build, for the builder. */
    const settled = new Set<string>()
    /** #build-conflict-agent: a resolve session settles the open merge of `tip` inside this pass. A
     *  looping verdict on it ends that session only: the builder takes the work. */
    const resolve = async (files: string[], tip: string, name: string): Promise<ResolveRecord> => {
      const wasLooping = looping
      const r = await resolveConflict({
        worktree,
        tip,
        message: tipInMessage(id, ticket.title),
        ticket: id,
        title: ticket.title,
        files,
        checks: stageChecks(brief.checks).stat.map((i) => brief.checks[i]),
        session: (prompt, attempt, resume) =>
          session(attempt === 1 ? name : `${name}-again`, prompt, RESOLVER_TOOLS, { role: 'resolver', ...(resume ? { resume } : {}) }),
        // The output goes to a file with no check step: a box of the pass's checks reads those.
        check: async (cmd, i, attempt) => {
          const c = await runCheck(worktree, cmd, opts.checkTimeoutMs ?? CHECK_TIMEOUT_MS, opts.signal)
          writeFileSync(join(sessionDir, `${name}-check-${i + 1}-${attempt}.txt`), c.output ?? c.tail)
          return c
        },
        install,
        signal: opts.signal,
      })
      looping = wasLooping
      if (r.ok) for (const f of r.files) settled.add(f)
      console.error(`  ${name}: ${r.ok ? `settled ${files.length} conflicted file(s)` : 'did not settle the merge, the builder takes it'}`)
      return r
    }
    /** #build-conflict-agent: the conflict a sent-back ticket starts with. */
    let openConflict = resolving?.length ? resolving : undefined

    /** Why the next pass is a decision pass, if it is one (#build-missing-decision). */
    let decision: string | undefined = firstDecision(ticket.whatToBuild)
    /** #build-router: the failed passes charged against the ticket's budget, and those whose
     *  failure was not the ticket's fault. The second count has a ceiling of its own, so a
     *  machine that stays broken cannot keep one build alive for ever. A build that goes on
     *  after its process died keeps the free passes it spent, the death included (#build-died). */
    let charged = 0
    let uncharged = freeSinceDeath(readBoard(boardPath), id)
    /** #build-router: the rungs of the repair ladder each fingerprint has used, across every
     *  build of the ticket. */
    const ladder = new Map<string, Rung[]>(priorFingerprints(readBoard(boardPath), id).map((f) => [f, []]))
    /** Why the build stops before its budget is used: no progress, or the money ceiling. */
    let stopWhy: string | undefined
    /** #build-arbiter: the question the arbiter could rank no option for. The build ends on it. */
    let question: string | undefined
    /** The note the next pass reads when its last pass repeated an earlier one. */
    let repeat: string | undefined
    // #build-budget-money: the line that flags this ticket, once. #build-budget-money-hard: the
    // money it may spend across its builds.
    const lines = moneyLines(greenCosts(readBoard(boardPath)))
    const ceiling = opts.moneyCeilingUsd ?? lines.stop
    const spentBefore = spentOn(readBoard(boardPath), id)
    let flagged = readBoard(boardPath).some((e) => e.type === 'ticket.over-budget' && (e.payload as { id: string }).id === id)
    /** #pipe-grader-converge: the last grade, for the next grader. #build-findings-ledger: it
     *  starts from the ticket's last grade in an earlier build, so a rebuild after a conflict
     *  checks the known gaps and regressions, not a fresh reading. */
    let earlier: GradeLine[] | undefined = lastGrade(pipeline, id)
    /** #build-review-final: the final reviews this build ran. */
    let finalReviews = 0
    for (let pass = 1; charged < opts.cap && uncharged < maxUncharged() && !stopWhy; pass++) {
      if (opts.signal?.aborted) {
        end = 'stopped'
        break
      }
      currentPass = pass
      // #pipe-visual-shots: an empty folder, so the judge never reads an earlier pass's screen.
      const shots = freshShotsDir(sessionDir, pass)
      // #build-report-local: an empty report folder of the pass's own, beside its screenshots.
      const report = freshReportDir(sessionDir, pass)
      const passStart = started('pass', { pass })
      looping = undefined
      const proposed = proposalsNow()
      // #build-dispute-builder-names-cause-last: the cause this pass names is a board event it
      // writes during the pass, after this line.
      const causeSince = readBoard(boardPath).at(-1)?.seq ?? 0
      /** The resolve session of this pass. A sent-back conflict goes to it before any builder. */
      let resolved: ResolveRecord | undefined
      /** The pass only settles a conflict: no builder session, and no new review. */
      let resolveOnly = false
      if (openConflict) {
        resolved = await resolve(openConflict, base, `resolve-${pass}`)
        openConflict = undefined
        // #build-merge-red: a ticket sent back for a red check has that check to fix, so the
        // builder runs after the session too.
        const redCheck = lastFailure?.kind === 'merge' && !lastFailure.conflict
        resolveOnly = resolved.ok && !redCheck
        if (lastFailure?.kind === 'merge') {
          if (!resolved.ok) lastFailure = { ...lastFailure, resolver: resolved.why }
          else if (redCheck) lastFailure = { ...lastFailure, resolving: [] }
        }
        if (opts.signal?.aborted) {
          end = 'stopped'
          break
        }
      }
      const agent: HeadlessResult = resolveOnly
        ? { stdout: '' }
        : await session(
            `pass-${pass}`,
            buildPrompt({
              ...brief,
              pass,
              base,
              lastFailure,
              root: cwd,
              resumed,
              proposed,
              earlier: ticketHistory(cwd, pipeline, id, loopRun),
              decision,
              repeat,
              ticketId: id,
              decisions: decisionsSection(runDecisions()),
              order: softOrder(),
              report: { dir: report, ...(lastReport ? { previous: lastReport } : {}) },
              settled: [...settled],
              allTests: read.redMain,
              // #build-check-time-hard: the numbers the checks of this pass run under.
              limits: {
                checkMs: opts.checkTimeoutMs ?? CHECK_TIMEOUT_MS,
                testMs: testLimitMs(),
                silenceMs: checkSilenceMs(),
                lastFullRun: lastCheckTimes(readBoard(boardPath)),
              },
            }),
            BUILDER_TOOLS,
            {
              role: 'builder',
              command: BUILD_COMMAND,
              onAsk,
              instructions: true,
              dirs: [report, ...(lastReport ? [lastReport] : [])],
              env: { [REPORT_ENV]: report, WERK_TEST_TIMEOUT_MS: String(testLimitMs()), ...changeSet() },
            },
          )
      if (agent.stopped && looping === undefined) {
        end = 'stopped'
        break
      }
      // #build-commits-loop: the builder commits its own work; the loop keeps only what it left.
      await addAll(worktree)
      const left = porcelainPaths((await runGit(worktree, ['status', '--porcelain', '--untracked-files=no'])).stdout)
      // A merge the pass left open is closed here even when it changes no file.
      const merging = (await runGit(worktree, ['rev-parse', '-q', '--verify', 'MERGE_HEAD'])).code === 0
      if (left.length || merging) {
        const how: PassEnd =
          looping !== undefined
            ? 'looping'
            : agent.offline
              ? 'offline'
              : agent.silent
                ? 'silence'
                : agent.timedOut
                  ? 'timeout'
                  : agent.error
                    ? 'error'
                    : 'ok'
        await runGit(worktree, [
          'commit',
          '--no-verify',
          '-m',
          left.length ? leftoverMessage(id, pass, how, left) : tipInMessage(id, ticket.title),
        ])
      }
      const wroteReport = existsSync(join(report, REPORT_FILE))
      if (wroteReport) lastReport = report
      const record: PassRecord = {
        turns: agent.turns,
        agentError: agent.error,
        silent: agent.silent && !agent.offline,
        commit: (await runGit(worktree, ['rev-parse', 'HEAD'])).stdout.trim(),
        checks: [],
        green: false,
        // #build-report-local: the pass's report folder, when the pass wrote a report.
        ...(wroteReport ? { report: relative(cwd, report) } : {}),
        ...(resolved ? { resolve: resolved } : {}),
      }
      // #ms-review-acted: did this pass change code where the last brief's review
      // findings pointed? The measure of how much of a review the builder uses.
      const inBrief = reviewFindingsIn(lastFailure)
      if (inBrief.length && prevCommit && record.commit) {
        const diff = await runGit(worktree, ['diff', '-U0', prevCommit, record.commit])
        if (diff.code === 0) record.reviewActed = actedOn(inBrief, changedRanges(diff.stdout))
      }
      const named = lastFailure && asksCause(lastFailure) ? causeNamed(readBoard(boardPath), id, causeSince) : undefined
      if (named) record.causeOfLast = named
      if (decision && !resolveOnly) record.decision = decision
      // A sent-back ticket's first pass follows a red merge, which has no pass record here.
      if (pass === 1 && lastFailure) record.gateOfLast = gateOf(lastFailure)

      // #build-tip-in: the main line's tip goes into the branch before any check runs. A
      // clean merge moves the base to the tip, so the grader's diff stays this ticket's own.
      let tipClash: Failure | undefined
      if (looping === undefined && !agent.silent && !agent.offline && !agent.timedOut) {
        // #build-git-transient: a git that cannot read the tip under load skips the tip-in for
        // this pass; the merge queue still merges onto the real tip.
        const tip = await mainLineTip(repo, opts.mainLine ?? MAIN_LINE).catch((e) => {
          if (e instanceof GitFailure) return base
          throw e
        })
        if (tip !== base) {
          const merged = await mergeTipIn(worktree, tip, id, ticket.title)
          if (merged === 'clean') base = tip
          else if (merged !== 'skipped') {
            record.resolve = await resolve(merged.files, tip, record.resolve ? `resolve-${pass}-tip` : `resolve-${pass}`)
            if (record.resolve.ok) base = tip
            else
              tipClash = {
                kind: 'merge',
                cmd: `git merge ${opts.mainLine ?? MAIN_LINE}`,
                code: 1,
                tail: merged.tail,
                conflict: true,
                resolving: merged.files,
                resolver: record.resolve.why,
              }
          }
        }
      }
      let failure: Failure | undefined
      /** Every check of this pass, with its whole output, for the failure record. */
      let allChecks: CheckResult[] = []
      /** #build-baseline: red tests that are red on the base commit too. They do not fail the pass. */
      const masked: string[] = []
      const checksRun = looping === undefined && !agent.offline && !agent.silent && !agent.timedOut && !tipClash
      const installFailed = checksRun ? await install() : undefined
      if (looping !== undefined) failure = { kind: 'looping', reason: looping }
      else if (agent.offline) failure = { kind: 'offline', detail: agent.offline }
      else if (agent.silent) failure = { kind: 'silence', detail: agent.error ?? 'no event' }
      // #build-overseer-loop: a builder session that ended at the cap fails its pass with the
      // reason, and its work, committed above, is not checked.
      else if (agent.timedOut) failure = { kind: 'timeout', detail: agent.error ?? 'the wall-clock cap' }
      else if (tipClash) failure = tipClash
      else if (installFailed) failure = { kind: 'check', cmd: 'bun install --frozen-lockfile', code: 1, tail: installFailed }
      else {
        const flakyChecks: string[] = []
        const flakyTests: string[] = []
        // One check, by its place in the ticket's list.
        const runOne = async (i: number): Promise<CheckResult> => {
          const cmd = brief.checks[i]
          let c = await checkStep(worktree, cmd, pass, `check-${pass}-${i + 1}.txt`, shots)
          // #ms-fail-cause: a red check runs once more on the same commit. Green on the rerun is
          // the check's verdict, with the cause flaky, and the pass goes on. A check that could
          // not judge the code already has its cause, so it is not run again.
          // #ms-fail-cause-load: the rerun waits for a quiet machine, so a test that timed out
          // under the load of other builds is judged alone.
          if (!c.ok && !c.infra) {
            await waitQuiet()
            const rerun = await checkStep(worktree, cmd, pass, `check-${pass}-${i + 1}-rerun.txt`, shots, true)
            if (rerun.ok) {
              flakyChecks.push(cmd)
              flakyTests.push(...redTestsIn(c.output ?? ''))
              c = rerun
            }
          }
          // #build-baseline: a check still red is compared with the same check on the base
          // commit, run now, under the same load. When every red test is red there too, the
          // check is green against the baseline, and its red tests are masked, not fixed.
          if (!c.ok && !c.infra) {
            const red = redTestsIn(c.output ?? '')
            noteRedTests(cwd, id, red)
            // #build-full-suite-main: a ticket that repairs a red main line has that red as its
            // job, so nothing of it is masked.
            if (red.length && !envSignature(c.output) && !read.redMain) {
              const onBase = await baseRedTests(repo, base, cmd, opts.checkTimeoutMs ?? CHECK_TIMEOUT_MS, opts.signal)
              if (onBase && red.every((t) => onBase.includes(t))) {
                masked.push(...red)
                console.error(`  ${cmd}: ${red.length} red test(s) are red on the base commit too; masked`)
                c = { ...c, ok: true }
              }
            }
          }
          return c
        }
        // #build-stages: stage one runs the static checks together. Only when they are green does
        // stage two run the other checks and every gate (the grader and the review) together.
        const stages = stageChecks(brief.checks)
        const results = new Map<number, CheckResult>()
        const runStage = async (idx: number[], beside?: Promise<GateOutcome[]>) => {
          const [done, out] = await Promise.all([Promise.all(idx.map(async (i) => [i, await runOne(i)] as const)), beside])
          for (const [i, c] of done) results.set(i, c)
          return out
        }
        const gates = opts.gates ?? DEFAULT_GATES
        // #build-grade-defer: a failure now would use up the cap.
        const lastChance = charged + 1 >= opts.cap
        let besideOut: GateOutcome[] = []
        await runStage(stages.stat)
        if ([...results.values()].every((c) => c.ok)) {
          // #build-missing-decision: what this ticket's builds proposed counts as decided,
          // the proposals of this very pass included.
          const judged = [...brief.cards, ...proposalsNow()]
          const followed = recordedCards(followedNow(), proposalsNow())
          const made = decisionsSection(runDecisions())
          const order = softOrder()
          const runGate = (gate: Gate) =>
            gate({
              worktree,
              base,
              ticket,
              stories: gateStories,
              judged,
              ...(followed ? { followed } : {}),
              ...(earlier ? { earlier } : {}),
              ...(made ? { decisions: made } : {}),
              ...(order ? { order } : {}),
              pass,
              session,
            })
          besideOut = (await runStage(stages.run, Promise.all(gates.map(runGate)))) ?? []
          const checks = [...results.keys()].sort((x, y) => x - y).map((i) => results.get(i)!)
          const redNow = checks.some((c) => !c.ok)
          const fails: Failure[] = []
          const takeGate = (gateOut: GateOutcome): boolean => {
            let out = gateOut
            Object.assign(record, out.record)
            if (looping !== undefined) {
              // #build-overseer-loop: a looping gate session is cancelled like a looping builder,
              // and the next pass gets the reason.
              fails.push({ kind: 'looping', reason: looping })
              return false
            }
            // #build-dispute: a line the arbiter waived for this ticket fails it no more, unless
            // the grader calls it a regression.
            if (out.failure?.kind === 'grade') {
              const w = waivedNow()
              const lines = out.failure.lines.filter((l) => !w.has(l.card) || (l as GradeLine).regression)
              out = { ...out, failure: lines.length ? { ...out.failure, lines } : undefined }
            }
            // #build-findings-ledger: every grade is the next grader's starting point.
            if (Array.isArray(out.record.grade)) earlier = out.record.grade as GradeLine[]
            else if (out.failure?.kind === 'grade') earlier = out.failure.lines
            if (out.failure?.kind === 'grade' && lastChance && deferrable(out.failure.lines)) {
              if (!redNow) {
                deferred = out.failure.lines
                record.deferred = deferred.map((l) => l.card)
              }
              return true
            }
            if (out.failure) {
              fails.push(out.failure)
              return false
            }
            return true
          }
          if (redNow) fails.push(checkFailure(checks))
          // The gates ran beside the checks, so every red one reaches the next brief.
          for (const out of besideOut) takeGate(out)
          if (fails.length) failure = fails.length > 1 ? ({ ...fails[0], also: fails.slice(1) } as Failure) : fails[0]
          if (fails.length > 1) record.alsoFailed = fails.slice(1).map((f) => gateOf(f as Failure))
        } else {
          failure = checkFailure([...results.keys()].sort((x, y) => x - y).map((i) => results.get(i)!))
        }
        const all = [...results.keys()].sort((x, y) => x - y).map((i) => results.get(i)!)
        allChecks = all
        record.checks = all.map((c) => ({ cmd: c.cmd, ok: c.ok, code: c.code, ms: c.ms }))
        if (masked.length) record.masked = masked
        if (flakyChecks.length) record.flakyChecks = flakyChecks
        if (flakyTests.length) record.flakyTests = flakyTests
        // #ms-test-runs-slow: a green test near its time limit is a warning on the pass record.
        const slow = all.flatMap((c) => slowTestsIn(c.output ?? ''))
        if (slow.length) {
          record.slowTests = slow
          for (const l of slow) console.error(`  slow test: ${l}`)
        }
        const infra = all.find((c) => !c.ok && c.infra)
        if (infra) record.infra = infra.infra
      }
      // #build-dispute: the builder says a grader finding is wrong, and the grader holds the
      // same line again. The arbiter rules; a waived line no longer fails the ticket.
      if (failure && named?.cause === 'false-finding' && !opts.signal?.aborted) {
        const waived = await settleDispute(failure, lastFailure, named.why, pass, named.lines)
        if (waived.length) {
          failure = withoutLines(failure, waived)
          record.waived = waived
        }
      }
      // #val-heldout-own: the ticket's own held-out steps run on the candidate. A red step goes
      // back to the builder with what its test saw.
      /** #build-heldout-main-clash: the held-out steps that failed this pass, when they did. */
      let stepsRed: string[] | undefined
      /** #val-heldout-notrun-before-merge: the extra try of the steps this candidate did not run. */
      let stepsBeforeMerge: GateOutcome['beforeMerge']
      if (!failure && looping === undefined && !opts.signal?.aborted && opts.stepsGate) {
        const out = await opts.stepsGate({
          worktree,
          base,
          ticket,
          stories: gateStories,
          judged: brief.cards,
          ...(lastReport ? { report: lastReport } : {}),
          pass,
          session,
        })
        Object.assign(record, out.record)
        failure = out.failure
        if (failure) stepsRed = redSteps(stepRows(out.record))
        stepsBeforeMerge = out.beforeMerge
      }
      // #build-review-final: one review of the candidate that passed its checks and its grader.
      // Its blocking findings send the change back; past the last review a green pass merges.
      // #build-conflict-agent: a pass that only settled a conflict gets no new review.
      if (!failure && !resolveOnly && looping === undefined && !opts.signal?.aborted && finalReviews < MAX_FINAL_REVIEWS) {
        finalReviews++
        for (const gate of opts.finalGates ?? FINAL_GATES) {
          const out = await gate({ worktree, base, ticket, stories: gateStories, judged: brief.cards, shots, principles, pass, session })
          Object.assign(record, out.record)
          failure ??= looping !== undefined ? { kind: 'looping', reason: looping } : out.failure
          // Each final gate reads only a candidate that every gate before it passed.
          if (failure) break
        }
      }
      // #val-heldout-notrun-before-merge: a candidate green on every other step tries its not-run
      // held-out steps once more before it goes to the merge queue. A step red on that try fails
      // the pass the way a red step of the gate does.
      if (!failure && looping === undefined && !opts.signal?.aborted && stepsBeforeMerge) {
        const out = await stepsBeforeMerge()
        Object.assign(record, out.record)
        failure = out.failure
        if (failure) stepsRed = redSteps(stepRows(out.record))
      }
      if (opts.signal?.aborted) {
        end = 'stopped'
        break
      }

      record.green = !failure
      record.failure = failure?.kind
      if (failure) record.gate = gateOf(failure)
      // #build-failure-record: the class of a red pass comes from program facts. The cause the
      // builder named is kept as a hint and never makes a pass free.
      let rec: FailureRecord | undefined
      if (failure) {
        const redCheck = failure.kind === 'check' ? allChecks.find((c) => !c.ok && c.cmd === failure!.cmd) : undefined
        const tree = (await runGit(worktree, ['rev-parse', 'HEAD^{tree}'])).stdout.trim()
        const output = redCheck?.output
        rec = classify({
          failure,
          tree,
          checkInfra: redCheck?.infra,
          output,
          redTests: output ? redTestsIn(output) : [],
          recurring: recurring(cwd, id),
          named,
          ...(stepsRed?.length ? await stepClashOf(repo, pipeline, id, base, stepsRed) : {}),
        })
        record.failureRecord = rec
        console.error(`  failure record: ${rec.class}${rec.charged ? ', charged' : ', not charged'} — ${rec.why}`)
      }
      // #build-arbiter: a gap the grader says needs a decision gets one now, from the arbiter,
      // and the next pass builds on it. Only a question no option can answer stops the build.
      if (rec?.class === 'person-gap') {
        const open = await arbitrateGaps(personGaps(failure), pass)
        if (open) {
          stopWhy = `a question no option answers: ${open}`
          question = open
        }
      }
      // #build-router: only the ticket's own fault costs a pass of its budget.
      if (rec?.charged) charged++
      // #build-offline: an offline pass is outside the ceiling of free passes too: no model step
      // starts while the connection is down, so such passes cannot pile up.
      else if (rec && rec.class !== 'offline') uncharged++
      repeat = undefined
      if (rec?.charged) {
        // #build-router: a fingerprint seen before means the pass changed nothing that counts.
        // The ladder takes the next rung for it, once each.
        const used = ladder.get(rec.fingerprint)
        if (!used) ladder.set(rec.fingerprint, [])
        else {
          const rung = nextRung(used, false)
          used.push(rung)
          record.rung = rung
          if (rung === 'stop')
            stopWhy = `no progress: pass ${pass} ended on the same tree with the same failure as an earlier pass, after a fresh pass was told so`
          else
            repeat = `Pass ${pass} ended on the same code tree with the same failure as an earlier pass: ${rec.why}. Repeating that approach will fail again. Read the failure history, then take a different approach to the same goal.`
        }
      }
      // #build-router: an environment or infrastructure failure waits for a quiet machine
      // before the next pass, instead of spending a pass on the same load.
      if (rec && (rec.class === 'env' || rec.class === 'infra')) await waitQuiet()
      // #build-budget-money: the first pass over the line flags the ticket, and the build goes on.
      const spent = spentBefore + result.costUsd
      if (!flagged && spent >= lines.over) {
        flagged = true
        board('ticket.over-budget', { id, loopRun, pass, spentUsd: Math.round(spent * 100) / 100, lineUsd: lines.over })
        console.error(`  over budget: $${spent.toFixed(2)} spent, the line is $${lines.over.toFixed(2)}`)
      }
      // #build-budget-money-hard: the ticket's money ceiling stops the build after the pass that crossed it.
      if (failure && !stopWhy && spent >= ceiling) stopWhy = `the money ceiling: $${spent.toFixed(2)} spent of $${ceiling.toFixed(2)}`
      const ms = ended('pass', passStart, { pass, result: record.green ? 'green' : 'red', pass_end: record }).payload.ms
      board('ticket.pass', {
        id,
        loopRun,
        pass,
        green: record.green,
        ...(rec && !rec.charged ? { free: true } : {}),
        ...(rec ? { fingerprint: rec.fingerprint, class: rec.class } : {}),
      })
      result.passes = pass
      // #build-missing-decision: a spec gap named, or the same thing raised twice in a row,
      // makes the next pass a decision pass.
      // #build-offline: a pass the connection cut off says nothing about the ticket, so the next
      // pass is told what the last real failure was, and is a decision pass if the last one was.
      const cutOff = failure?.kind === 'offline'
      if (!cutOff) decision = failure ? decisionTrigger({ before: lastFailure, last: failure, named }) : undefined
      if (decision) console.error(`  the next pass decides: ${decision}`)
      if (!cutOff) lastFailure = failure
      prevCommit = record.commit
      console.error(`  pass ${pass}: ${failure ? `red (${failure.kind})` : 'green'}, ${Math.round(ms / 1000)}s`)
      if (!failure) {
        end = 'green'
        break
      }
    }
    // The last read, after the checks, the grader and the review: an archive that came during
    // them still stops the build, so the ticket never moves to merging.
    if (end === 'green' && archived()) end = 'stopped'
    if (end === 'cap' && lastFailure?.kind === 'silence') end = 'silence'
    if (end === 'cap' && question) end = 'question'
    if ((end === 'cap' || end === 'silence') && !stopWhy && uncharged >= maxUncharged()) result.outside = 'passes'
    // The park names every gate the last pass failed: a held-out step beside a red check is the
    // one a person most needs to see.
    const lastGates = lastFailure
      ? [lastFailure, ...(lastFailure.also ?? [])].map((f) => gateText(gateOf(f as Failure))).join(', ')
      : 'none'
    if (end === 'cap' || end === 'question')
      detail =
        stopWhy ??
        (uncharged >= maxUncharged()
          ? `${uncharged} passes failed for reasons outside the ticket, last failure: ${lastGates}`
          : // opts.cap is what was left of the ticket's budget, so the count is this build's share only.
            `no charged pass left, ${charged} spent in this build${uncharged ? ` and ${uncharged} more not charged` : ''}, last failure: ${lastGates}`)
  } catch (e) {
    end = 'error'
    detail = e instanceof Error ? e.message : String(e)
    result.error = detail
    if (e instanceof GitFailure || isTransientGit({ code: 128, stderr: detail })) result.outside = 'git'
  } finally {
    // The worktree goes, the branch stays: it is the record of what the passes did. What still
    // runs in it goes first (#build-folder-reap).
    reap([worktree])
    const removed = await runGit(repo, ['worktree', 'remove', '--force', worktree])
    if (removed.code !== 0) {
      rmSync(worktree, { recursive: true, force: true })
      await runGit(repo, ['worktree', 'prune'])
    }
  }

  result.result = end
  if (detail) result.detail = detail
  // #prin-log: a stop or an error leaves the loop with a pass, a session or a check open. Each
  // gets its end. With no record of a pass, the measures of passes leave it out.
  for (const s of [...openSteps.values()]) {
    if (s.step === 'build') continue
    ended(s.step, s.since, {
      pass: s.pass,
      name: s.name,
      result: end,
      ...(detail ? { error: detail } : {}),
      ...(end === 'stopped' && archived() ? { archived: true as const } : {}),
    })
  }
  ended('build', buildSince, { result: end, costUsd: result.costUsd, ...(detail ? { error: detail } : {}) })
  board('ticket.build.ended', { id, loopRun, result: end, costUsd: result.costUsd, ...(detail ? { detail } : {}) })
  // #build-column-live: a broken build leaves no live session, so its ticket goes back to
  // ready with the failure as the reason. The branch stays.
  if (end === 'error' && foldBoard(readBoard(boardPath)).tickets.get(id)?.column === 'building') {
    board('ticket.moved', { id, to: 'ready', reason: `the build broke: ${detail ?? 'unknown error'}` })
  }
  // #build-missing-decision: the ticket now cites what its builds proposed, so a later
  // ruling on a proposal reaches it, merged or not.
  if (end === 'green') {
    const g2 = fold(readEvents(logPath))
    const ids = proposalsOf(g2, foldBoard(readBoard(boardPath)).tickets.get(id)).map((n) => n.id)
    if (ids.length) board('ticket.proposals', { id, cards: citePrints(g2, ids, { held: true }) })
  }
  // #build-grade-defer: the small gaps the ticket merges with become a follow-up after it.
  if (end === 'green' && deferred) fileGapFollowUp(cwd, { g: fold(readEvents(logPath)), of: id, run, gaps: deferred, ticket, boardPath })
  // The merge loop takes it from here (#build-merge).
  if (end === 'green') board('ticket.moved', { id, to: 'merging' })
  return result
}

/** A failed gate in a few words: a check by its command, or by its held-out step's name, which
 *  the steps gate gives as the command; every other gate by its kind and name. */
function gateText(g: GateDetail): string {
  if (g.gate === 'check') return g.name
  return 'name' in g ? `${g.gate} ${g.name}` : g.gate
}

/** #build-router: the failed passes in one build that were not the ticket's fault. Past it the
 *  build ends, and the run decides what the ticket waits for. WERK_MAX_UNCHARGED sets it lower, so
 *  a test of a build that ends this way needs few agent launches; nothing else sets it. */
const maxUncharged = () => (Number(process.env.WERK_MAX_UNCHARGED) >= 1 ? Math.floor(Number(process.env.WERK_MAX_UNCHARGED)) : 6)

/** #build-died: the free passes the build this one continues already spent. A death is one of
 *  them, and so is each free pass before it; an offline pass is not (#build-offline). Only a
 *  build that ended because its process died goes on, so any other end starts the count again. */
export function freeSinceDeath(events: ReturnType<typeof readBoard>, id: string): number {
  let n = 0
  for (const e of events) {
    const p = e.payload as { id?: string; result?: string; green?: boolean; free?: boolean; class?: string }
    if (p.id !== id) continue
    if (e.type === 'ticket.pass' && !p.green && p.free && p.class !== 'offline') n++
    else if (e.type === 'ticket.build.ended') n = p.result === 'died' ? n + 1 : 0
  }
  return n
}

/** #build-router: the fingerprints of this ticket's earlier red passes, from the board. */
function priorFingerprints(events: ReturnType<typeof readBoard>, id: string): string[] {
  return events.flatMap((e) =>
    e.type === 'ticket.pass' && (e.payload as { id: string }).id === id && (e.payload as { fingerprint?: string }).fingerprint
      ? [(e.payload as { fingerprint: string }).fingerprint]
      : [],
  )
}

/**
 * #build-stateless: the history of every earlier pass of the ticket, in every build of it, as a
 * section of the builder prompt. Read fresh before each pass from the pipeline log, and from the
 * builds' folders under .werk/runs, so the builder can open any earlier log. Empty before the
 * ticket's first pass. A pass recorded before its record held the red tests of a flaky check has
 * them read from the check's output file.
 */
export function ticketHistory(cwd: string, pipelinePath: string, id: string, current: string): string {
  const events = readPipeline(pipelinePath)
  const passes: HistoryPass[] = foldPasses(events).filter((p) => p.ticket === id)
  if (!passes.length) return ''
  const builds = [...new Set([...passes.map((p) => p.loopRun), current])]
  const runs = checkRuns(events, new Set(builds))
  for (const p of passes) {
    if (p.flakyTests || !p.flakyChecks?.length) continue
    const files = flakyRunFiles(p, runs)
      .map((f) => join(cwd, f))
      .filter((f) => existsSync(f))
    if (files.length) p.flakyTests = files.flatMap((f) => redTestsIn(readFileSync(f, 'utf8')))
  }
  const folders: RunFolder[] = builds.flatMap((b) => {
    const dir = resolve(cwd, '.werk', 'runs', b)
    if (!existsSync(dir)) return []
    const files = readdirSync(dir, { recursive: true }).map(String)
    return files.length ? [{ loopRun: b, dir, files }] : []
  })
  return historySection({ passes, current, folders, runs })
}

/**
 * #build-heldout-main-clash: the fact the failure record needs to tell red held-out steps that
 * the main line caused from the ticket's own. The last candidate is the ticket's latest earlier
 * pass, in any build, whose held-out steps ran. The main line merged in since when the pass's
 * base is not in that candidate's commit. Nothing when it did not, when no candidate ran before,
 * or when git cannot tell: the pass then counts as usual.
 */
async function stepClashOf(
  repo: string,
  pipelinePath: string,
  id: string,
  base: string,
  red: string[],
): Promise<{ stepClash?: { red: string[]; greenBefore: string[] } }> {
  const last = foldPasses(readPipeline(pipelinePath))
    .filter((p) => p.ticket === id && typeof p.commit === 'string' && stepRows(p).length)
    .at(-1)
  if (typeof last?.commit !== 'string') return {}
  // Exit 1: the base is not an ancestor of the candidate, so the main line moved in since.
  const moved = (await runGit(repo, ['merge-base', '--is-ancestor', base, last.commit])).code === 1
  return moved ? { stepClash: { red, greenBefore: greenSteps(stepRows(last)) } } : {}
}

/** #build-findings-ledger: the last grade any earlier build of the ticket recorded, from the
 *  pipeline log. Undefined for a ticket never graded. */
function lastGrade(pipelinePath: string, id: string): GradeLine[] | undefined {
  const graded = foldPasses(readPipeline(pipelinePath)).filter((p) => p.ticket === id && Array.isArray(p.grade))
  return graded.at(-1)?.grade as GradeLine[] | undefined
}

/** #build-budget-money: what the builds of a ticket cost so far, from the board. A move that
 *  lifts a stuck park gives the ticket a new budget, of money as of passes (#build-stuck-park). */
function spentOn(events: ReturnType<typeof readBoard>, id: string): number {
  let sum = 0
  let parked = false
  for (const e of events) {
    const p = e.payload as { id?: string; to?: string; check?: string; costUsd?: number }
    if (p.id !== id) continue
    if (e.type === 'ticket.moved' && p.to === 'blocked' && p.check === 'stuck') parked = true
    else if (e.type === 'ticket.moved' && parked && (p.to === 'ready' || p.to === 'building')) {
      parked = false
      sum = 0
    } else if (e.type === 'ticket.build.ended') sum += p.costUsd ?? 0
  }
  return sum
}

/** #build-budget-money: the cost of each ticket that went green, all its builds together. */
function greenCosts(events: ReturnType<typeof readBoard>): number[] {
  const done = foldBoard(events)
  return [...done.tickets.values()]
    .filter((t) => t.column === 'done' && !t.followUpOf && !t.monitor)
    .map((t) => spentOn(events, t.id))
    .filter((c) => c > 0)
}

/** #build-tip-in: merge the main line's tip into the branch checked out in `worktree`.
 *  `clean`: it merged, or the branch already had it. A clash leaves the merge open for the
 *  next pass and gives the conflicted files. `skipped`: git could not begin the merge, so the
 *  pass goes on without it and the merge queue decides. */
async function mergeTipIn(
  worktree: string,
  tip: string,
  id: string,
  title?: string,
): Promise<'clean' | 'skipped' | { files: string[]; tail: string }> {
  const merge = await runGit(worktree, ['merge', '--no-edit', '-m', tipInMessage(id, title), tip])
  if (merge.code === 0) return 'clean'
  const files = (await runGit(worktree, ['diff', '--name-only', '--diff-filter=U'])).stdout.split('\n').filter(Boolean)
  if (files.length) return { files, tail: tail(`${merge.stdout}\n${merge.stderr}`) }
  await runGit(worktree, ['merge', '--abort'])
  return 'skipped'
}

/** The package manifest and lockfile at the top of `tree`, as one string to compare. */
function manifests(tree: string): string {
  const read = (name: string) => (existsSync(join(tree, name)) ? readFileSync(join(tree, name), 'utf8') : '')
  return `${read('package.json')}\0${read('bun.lock')}`
}

/** #build-conflict: a worktree for `branch`, started at `from` with `base` merged
 *  in. Returns the files git left conflicted, none when the merge went through. Returns
 *  undefined, with no worktree left behind, when `from` is gone or git could not begin the
 *  merge: the caller then starts fresh from `base`. */
async function resolveOnto(
  repo: string,
  worktree: string,
  branch: string,
  from: string,
  base: string,
  id: string,
  title?: string,
): Promise<string[] | undefined> {
  const add = await runGit(repo, ['worktree', 'add', '-b', branch, worktree, from])
  if (add.code !== 0) return undefined
  const merge = await runGit(worktree, ['merge', '--no-edit', '-m', tipInMessage(id, title), base])
  if (merge.code === 0) return []
  const conflicted = (await runGit(worktree, ['diff', '--name-only', '--diff-filter=U'])).stdout.split('\n').filter(Boolean)
  if (conflicted.length) return conflicted
  // #build-folder-reap
  reap([worktree])
  await runGit(repo, ['worktree', 'remove', '--force', worktree])
  await runGit(repo, ['branch', '-D', branch])
  return undefined
}

/**
 * `werk run <plan run>`: the merge loop over one planned run. See #build-merge,
 * #build-parallel.
 *
 * The board is the state. Each turn of the loop folds .werk/board.jsonl and:
 *
 *   1. Moves a blocked ticket whose blockers are all done to ready, with the reason.
 *   2. Ends the build of a ticket a person archived (#ui-board-control).
 *   3. Puts one ticket in merging through the merge queue (src/merge.ts), a ticket back from a
 *      conflict first. Green: the main line moves, and the ticket is done; its own held-out
 *      steps already ran in its build (#val-heldout-own). Red: nothing merges, and
 *      the ticket goes back to building with the failure for its next pass. A checkout of the
 *      main line that blocks the move stops the run instead: it is not the ticket's fault. One
 *      merge at a time.
 *   4. Starts builds up to RUN_PARALLEL at once (src/build.ts): tickets in building first,
 *      then ready, each worktree off the main line's tip at its start. Two tickets that
 *      touch a module in common never build at the same time (#build-parallel).
 *
 * A ticket that stays red, uses its cap, or conflicts CONFLICT_LIMIT times in a row is parked
 * in blocked with the stuck hold. The tickets that need it wait behind it, and the rest go on
 * (#build-stuck-park). When nothing can build or merge, the whole held-out set runs once
 * more on the final tree. Each group of its red steps with a product cause files a follow-up,
 * and the loop builds those (#val-heldout-final-followup). The run ends when nothing can build
 * or merge and the final run filed nothing new: every agent decision becomes a proposed card,
 * and G2 opens on the run's digest (#build-run-digest).
 *
 * A run monitor in plain code reads the run's record after each build, merge and full run
 * (#build-run-monitor). A problem of the run's health gets a ticket of its own, which builds
 * first, or a line for the person. A short agent session judges a slow check and flaky tests
 * before their ticket is filed; no build or merge waits for it. While a repair of a red main
 * line goes on, no other ticket merges.
 *
 * The main line is the branch `main` of the target repository: tickets build from and merge
 * onto it, with no integration branch per run (#build-merge, #werk-base-branch,
 * #build-target).
 *
 * Because the loop reads only the board, a stopped run picks up where it was when it is
 * started again. A loop that ends moves what it left in building or merging back to ready
 * (#build-column-live).
 *
 * Starting `werk run` is the person's trigger for the whole run (#ui-board-control). The
 * board's trigger on one ticket starts nothing: it waits on the ticket for the run that holds
 * it (`run.started`) (#ui-board-control-trigger-waits).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { appendPipeline } from './pipeline.ts'
import { CHECK_TIMEOUT_MS, runCheck } from './loop.ts'
import type { CheckResult } from './loop.ts'
import { appendBoard, columns, foldBoard, readBoard, runHolder } from './board.ts'
import { paths } from './project.ts'
import { alive } from './board-routes.ts'
import type { BoardEventMap, Ticket } from './board.ts'
import { build, storyLines } from './build.ts'
import { fullRun } from './main-run.ts'
import { fullSuiteChecks, isStaticCheck } from './rubric.ts'
import type { BuildOptions, BuildResult } from './build.ts'
import {
  authorSteps,
  diagnoseSteps,
  dropBound,
  dropSetup,
  fileFollowUps,
  readHolds,
  readJudged,
  readSteps,
  releaseHold,
  rewriteSteps,
  runHeldout,
  staleSources,
  stepName,
  stepsFile,
} from './heldout.ts'
import type { Step } from './heldout.ts'
import { holdsMerges } from './run-monitor.ts'
import { judgeFinding, lookAtRun, repairRedMain } from './run-monitor-run.ts'
import type { Finding, Monitor } from './run-monitor-run.ts'
import { slowTestsIn } from './test-runs.ts'
import { redChecksOf, redTestsIn, stepRows } from './failure-record.ts'
import { evidenceDir } from './heldout-evidence.ts'
import { stepPrint, TICKETS_PER_WRITER, WRITERS_AT_ONCE } from './heldout-text.ts'
import { judgeFinal } from './final-sort.ts'
import { coveredSteps, finalFollowUps } from './final-sort-text.ts'
import type { FinalRed, RedGroup } from './final-sort.ts'
import { reportDirs } from './build-report.ts'
import { commitsSince, reportText, settleStep, type Judge } from './step-judge.ts'
import { lastGreen, OUTPUT_TAIL } from './step-judge-text.ts'
import { readTicketEvents } from './ticket-pipeline-read.ts'
import { proposalsOf } from './decision-pass.ts'
import { decidedClosure } from './loop.ts'
import { MAIN_LINE, mainLineTip, mergeTicket } from './merge.ts'
import type { GateStage, MergeResult } from './merge.ts'
import {
  CONFLICT_LIMIT,
  dependentsOf,
  sinceFullRun,
  uncheckedMerge,
  lastHeldout,
  lastMerged,
  mergedSteps,
  nextToBuild,
  nextToMerge,
  passesLeft,
  resumeOf,
  STUCK_HOLD,
} from './run-state.ts'
import { canStartBuild, isBusy, waitHealthy } from './load.ts'
import { parseTicket, ticketChecks } from './ticket.ts'
import type { ParsedTicket } from './ticket.ts'
import type { Graph } from './types.ts'
import { pipelineStamp, WERK_ROOT } from './stamp.ts'
import { ownStepsGate } from './own-steps.ts'
import { reviewRun } from './card-review-run.ts'
import { REVIEW_TIMEOUT_MS } from './card-review.ts'
import { digestOf } from './digest.ts'
import { foldPasses, readPipeline } from './pipeline.ts'
import { keepMainShots } from './visual.ts'

export { lastHeldout, mergeFailure } from './run-state.ts'

/** How many tickets build at the same time — #build-parallel. A first guess. */
export const RUN_PARALLEL = 3
/** #build-watchdog: the builds of one ticket that may end on a git failure under load in one
 *  run before the ticket is parked. */
export const MAX_GIT_ENDS = 1
/** How often a run with builds in flight looks at the board for a trigger or a stop. */
const POLL_MS = 1000
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** `gate`: build is over and G2 waits for a person. `done`: a person passed G2 for this tree.
 *  `heldout`: every ticket is merged, but a held-out step the binder cannot bind stays red.
 *  `checkout`: a merge went green, but the checkout of the main line refused the fast-forward. */
export type RunEnd = 'done' | 'gate' | 'stuck' | 'blocked' | 'heldout' | 'checkout' | 'stopped' | 'error'

/** #build-overseer-silence: the binder's test runs are long and quiet, so its silence and
 *  in-flight limits start at 3 minutes, not the builder's 60 seconds. */
export const HELDOUT_SILENCE_MS = 180_000

/** The label of the final held-out run starts with this (#val-heldout-final-sort). */
const FINAL_PREFIX = 'final-'

export type RunOptions = Omit<BuildOptions, 'loopRun' | 'startFrom' | 'lastFailure'> & {
  heldoutSilenceMs?: number
  /** #build-run-review: the time limit of the decision review at the end of the run. */
  reviewTimeoutMs?: number
  /** #build-run-budget: once the run's finished builds cost this much, no new build starts; the
   *  builds in flight finish, and the run ends at G2 with the rest listed as not built. */
  budgetUsd?: number
}

export type RunResult = {
  run: string
  end: RunEnd
  detail?: string
  /** #build-missing-decision: every card the run's builders proposed, first in the report,
   *  because each one waits for a person's ruling. `pending`: not accepted yet. */
  proposals: Array<{ card: string; title: string; ticket: string; pending: boolean }>
  builds: Array<Pick<BuildResult, 'ticket' | 'result' | 'passes' | 'branch' | 'loopRun'>>
  merges: Array<{ ticket: string; green: boolean; commit?: string; detail?: string }>
  heldout: Array<{ after: string; green: boolean; failed: string[]; binderErrors: string[]; followUps: string[]; groups?: RedGroup[] }>
  costUsd: number
}

/**
 * One merge attempt as a step of the pipeline log (#ms-store), under the build it merges.
 * Each check is a step of its own, with its whole output in a file beside the log, named by
 * the merge's start event (#ms-store-detail). A check carries no pass: it is not the builder's.
 */
function mergeStep(cwd: string, path: string, t: Ticket) {
  const build = t.loopRun ?? t.id
  const ref = { build, ticket: t.id }
  const since = Date.now()
  const seq = appendPipeline('step.started', { ...ref, step: 'merge', name: 'merge' }, { path }).seq
  const dir = join(cwd, '.werk', 'runs', build)
  return {
    check: async (
      tree: string,
      cmd: string,
      i: number,
      timeoutMs: number,
      signal?: AbortSignal,
      env?: Record<string, string>,
    ): Promise<CheckResult> => {
      const at = Date.now()
      appendPipeline('step.started', { ...ref, step: 'check', name: cmd }, { path })
      const c = await runCheck(tree, cmd, timeoutMs, signal, env)
      mkdirSync(dir, { recursive: true })
      const file = join(dir, `merge-${seq}-${i}.txt`)
      writeFileSync(file, c.output ?? c.tail)
      appendPipeline(
        'step.ended',
        {
          ...ref,
          step: 'check',
          name: cmd,
          ms: Date.now() - at,
          result: c.ok ? 'ok' : 'red',
          code: c.code,
          file: relative(cwd, file),
          ...(c.limit ? { limit: true as const } : {}),
          ...(c.silent ? { silent: true as const } : {}),
          ...(c.left ? { left: c.left } : {}),
        },
        { path },
      )
      return { ...c, file: relative(cwd, file) }
    },
    ended: (result: string, code?: number) =>
      appendPipeline(
        'step.ended',
        { ...ref, step: 'merge', name: 'merge', ms: Date.now() - since, result, ...(code !== undefined ? { code } : {}) },
        { path },
      ),
  }
}

function readTicketFile(cwd: string, t: Ticket): ParsedTicket | undefined {
  const file = join(cwd, t.file)
  return existsSync(file) ? parseTicket(t.file.split('/').pop()!, readFileSync(file, 'utf8')) : undefined
}

export async function runPlan(cwd: string, graph: () => Graph, run: string, opts: RunOptions): Promise<RunResult> {
  const boardPath = opts.boardPath ?? paths.board
  const board = <T extends Parameters<typeof appendBoard>[0]>(type: T, payload: Parameters<typeof appendBoard<T>>[1]) =>
    appendBoard(type, payload, { path: boardPath })
  const result: RunResult = { run, end: 'done', proposals: [], builds: [], merges: [], heldout: [], costUsd: 0 }
  const sessionDir = join(cwd, '.werk', 'runs', `${run.replace(/[^A-Za-z0-9_.-]+/g, '-')}-heldout`)
  // #build-overseer: the in-flight watch covers the binder too, whose test runs can be long and quiet.
  const pipelinePath = opts.pipelinePath ?? paths.pipeline
  const heldoutSilenceMs = opts.heldoutSilenceMs ?? HELDOUT_SILENCE_MS
  const inflight = opts.overseer?.inflight && {
    ...opts.overseer.inflight,
    flatMs: Math.max(opts.overseer.inflight.flatMs, heldoutSilenceMs),
  }
  const limits = { timeoutMs: opts.passTimeoutMs, silenceMs: heldoutSilenceMs, sessionDir, signal: opts.signal, inflight, pipelinePath }
  /** Ends the held-out runs and the full run in flight when the run stops for a reason that is
   *  not theirs. */
  const heldoutStop = new AbortController()
  const mainLine = opts.mainLine ?? MAIN_LINE
  // #build-target: git, the worktrees, the checks, the merge and the binder run in the
  // target; the board, the tickets, the specs and the steps stay in cwd.
  const repo = opts.repo ?? cwd
  /** #build-run-monitor: what the monitor reads and writes. */
  const monitor: Monitor = { cwd, run, boardPath, pipelinePath, limitMs: opts.checkTimeoutMs ?? CHECK_TIMEOUT_MS, graph, repo, mainLine }
  /** Something ended that the monitor has not looked at: a build, a merge or a full run. A run
   *  that starts again looks first at what the last one left. */
  let unseen = true

  /** The steps of the run's merged tickets only (#st-heldout-merged-only). */
  const heldoutSteps = () => mergedSteps(readSteps(cwd, run), mine().all)

  /** What the step author reads for one ticket: the same brief as its builder. */
  const authorBrief = (parsed: ParsedTicket, g: Graph, ticketId: string) => {
    // The cards a merged follow-up of the ticket proposed are cards the steps may rest on
    // (#st-heldout-step-contradiction).
    const proposed = mine()
      .all.filter((t) => t.followUpOf === ticketId && t.column === 'done')
      .flatMap((t) => proposalsOf(g, t))
    const cards = decidedClosure(g, parsed.cites)
    return {
      ticket: parsed,
      stories: specStories(cwd, run, parsed),
      cards: [...cards, ...proposed.filter((n) => !cards.some((c) => c.id === n.id))],
    }
  }

  /** The tickets that no merge has brought in yet: the owners a binder may name for a capability
   *  the main line lacks (#val-heldout-unbuilt). A follow-up owns no scope. */
  const unmerged = () =>
    mine()
      .all.filter((t) => t.column !== 'done' && !t.followUpOf && !t.monitor)
      .map((t) => ({ id: t.id, title: t.title }))

  /** What the binder last saw for each red step, for a diagnosis (#st-followup-diagnose). */
  const seenDetail = new Map<string, string>()
  /** A step is diagnosed once: a second cap on it is left to a person, so no loop of refiled follow-ups runs. */
  const diagnosed = new Set<string>()

  /** #st-followup-diagnose: a step follow-up parked at its cap. A separate agent names the part
   *  that is wrong for each step. A step, test or setup fault is fixed here: the bound test is
   *  dropped so the binder binds it again (a wrong setup script drops every kept test with it), a wrong step is rewritten, and the follow-up, which
   *  no builder can finish, is archived. A code fault leaves it parked for a person. */
  const diagnose = async (t: Ticket, why: string) => {
    if (!t.followUpOf || t.rework || !t.steps?.length) return
    const source = mine().all.find((x) => x.id === t.followUpOf)
    const parsed = source && readTicketFile(cwd, source)
    if (!source || !parsed) return
    const signal = limits.signal ? AbortSignal.any([limits.signal, heldoutStop.signal]) : heldoutStop.signal
    const red = readSteps(cwd, run)
      .filter((s) => t.steps!.includes(s.id) && !diagnosed.has(s.id))
      .map((s) => ({ ...s, detail: seenDetail.get(s.id) ?? '' }))
    if (!red.length) return
    for (const s of red) diagnosed.add(s.id)
    console.error(`  ${t.id} is parked with ${red.length} red step(s): a diagnosis names the cause`)
    const d = await diagnoseSteps(cwd, {
      ...limits,
      signal,
      run,
      ticketId: source.id,
      brief: authorBrief(parsed, graph(), source.id),
      red,
      stopped: why,
    })
    result.costUsd += d.costUsd
    const fixable = red.filter((s) => (d.causes.get(s.id)?.cause ?? 'code') !== 'code')
    for (const s of red)
      console.error(
        `    ${stepName(s)}: ${d.causes.get(s.id)?.cause ?? 'code'}${d.causes.get(s.id)?.why ? `: ${d.causes.get(s.id)!.why}` : ''}`,
      )
    // Every step is a code fault, or no cause could be named: a person decides.
    if (!fixable.length) return
    // A wrong setup script is shared by every bound test, so it and every kept test go.
    if (fixable.some((s) => d.causes.get(s.id)!.cause === 'setup')) dropSetup(cwd, run)
    else
      dropBound(
        cwd,
        run,
        fixable.map((s) => s.id),
      )
    const wrong = fixable.filter((s) => d.causes.get(s.id)!.cause === 'step')
    if (wrong.length) {
      const r = await rewriteSteps(cwd, {
        ...limits,
        signal,
        run,
        ticketId: source.id,
        brief: authorBrief(parsed, graph(), source.id),
        changed: wrong.map((s) => `the diagnosis of ${stepName(s)}: ${d.causes.get(s.id)!.why}`),
      })
      result.costUsd += r.costUsd
      board('ticket.steps', {
        id: source.id,
        count: r.count,
        file: stepsFile(cwd, run, source.id).slice(cwd.length + 1),
        rewritten: wrong.map((s) => s.id),
        ...(r.error ? { error: r.error } : {}),
      })
      if (r.error) return
    }
    // A code fault among the steps keeps the follow-up: it builds for the steps that stay red.
    if (fixable.length < red.length) return
    board('ticket.archived', {
      id: t.id,
      reason: `diagnosis: ${[...new Set(fixable.map((s) => d.causes.get(s.id)!.cause))].join(', ')} was wrong, not the code; the next held-out run runs the steps again`,
    })
  }

  /** #val-heldout-fresh: one rewrite per ticket at a time, shared by the held-out runs that
   *  start while it runs. */
  const rewriting = new Map<string, Promise<string | undefined>>()
  /** Rewrite the steps of every merged ticket whose source card changed since they were
   *  written. Returns the tickets whose rewrite failed, with why: their steps stay stale, so
   *  they do not run. */
  const freshen = async (signal: AbortSignal, only?: string): Promise<Map<string, string>> => {
    const g = graph()
    const failed = new Map<string, string>()
    const holds = readHolds(cwd, run)
    // `only`: one ticket's own steps, before its build runs them (#val-heldout-own).
    const tickets = mine().all.filter((t) => (only ? t.id === only : t.column === 'done') && !t.followUpOf && !t.monitor)
    await Promise.all(
      tickets.map(async (t) => {
        const parsed = readTicketFile(cwd, t)
        if (!parsed) return
        const brief = authorBrief(parsed, g, t.id)
        // #st-heldout-step-contradiction: the held steps are rewritten from the cards and the
        // proposal once the ticket that judges them has merged.
        const hold = holds.get(t.id)
        const released = hold && mine().all.find((x) => x.id === hold.decision)?.column === 'done'
        const changed = [...staleSources(cwd, run, t.id, brief.cards), ...(released ? hold.cards : [])]
        if (!changed.length) return
        let p = rewriting.get(t.id)
        if (!p) {
          console.error(`  steps of ${t.id}: a source card changed (${changed.join(', ')}); the step author rewrites them`)
          p = rewriteSteps(cwd, { ...limits, signal, run, ticketId: t.id, brief, changed }).then((r) => {
            result.costUsd += r.costUsd
            board('ticket.steps', {
              id: t.id,
              count: r.count,
              file: stepsFile(cwd, run, t.id).slice(cwd.length + 1),
              rewritten: changed,
              ...(r.error ? { error: r.error } : {}),
            })
            if (!r.error && released) releaseHold(cwd, run, t.id)
            return r.error
          })
          rewriting.set(t.id, p)
          void p.finally(() => rewriting.delete(t.id))
        }
        const error = await p
        if (error) failed.set(t.id, error)
      }),
    )
    return failed
  }

  /** #val-heldout-own-leaves: what the judge of a red step works with, in a build and in the
   *  final run. */
  const judgeOf = (signal: AbortSignal | undefined): Judge => ({
    ...limits,
    signal,
    cwd,
    run,
    boardPath,
    graph,
    brief: (ticket) => {
      const t = mine().all.find((x) => x.id === ticket)
      const parsed = t && readTicketFile(cwd, t)
      return parsed ? authorBrief(parsed, graph(), ticket) : undefined
    },
  })
  /** What the judge of a red step of the final run reads beside the step: the report of the
   *  ticket's last builder, and, for a step that was green before, the commits since then. */
  const finalRed = async (s: Step, detail: string, tip: string): Promise<FinalRed> => {
    const dir = reportDirs(readTicketEvents(s.ticket, pipelinePath)).at(-1)
    const report = reportText(dir && resolve(cwd, dir))
    const inPass = foldPasses(readPipeline(pipelinePath))
      .filter((p) => p.ticket === s.ticket && stepRows(p).some((r) => r.id === s.id && r.result === 'pass' && r.out !== 'vacuous'))
      .flatMap((p) => (typeof p.commit === 'string' ? [{ at: p.at, commit: p.commit }] : []))
    const ids = new Set(mine().all.map((t) => t.id))
    const inFinal = readBoard(boardPath).flatMap((e) => {
      if (e.type !== 'ticket.heldout') return []
      const p = e.payload as BoardEventMap['ticket.heldout']
      return ids.has(p.id) && p.commit && p.passed?.includes(s.id) ? [{ at: e.at, commit: p.commit }] : []
    })
    const green = lastGreen([...inPass, ...inFinal])
    const since = green ? await commitsSince(repo, green, tip) : undefined
    return { ...s, detail, ...(report ? { report } : {}), ...(since ? { since } : {}) }
  }
  /** #val-heldout-own: the whole held-out set runs once on the final tree, as evidence for the
   *  digest. A step the binder could not run is not run, not red (#val-heldout-notrun). Nor is a
   *  step whose source card changed and could not be rewritten (#val-heldout-fresh). */
  const heldout = async (after: Ticket, label: string, tip?: string) => {
    const signal = limits.signal ? AbortSignal.any([limits.signal, heldoutStop.signal]) : heldoutStop.signal
    const unfresh = await freshen(signal)
    if (signal.aborted) return false
    const holds = readHolds(cwd, run)
    const all = heldoutSteps()
    const held = (s: Step) => holds.get(s.ticket)?.steps.includes(s.id) ?? false
    const steps = all.filter((s) => !unfresh.has(s.ticket) && !held(s))
    const stale = all
      .filter((s) => unfresh.has(s.ticket))
      .map((s) => `${stepName(s)}: a source card changed, and the step author could not rewrite it: ${unfresh.get(s.ticket)}`)
    // #st-heldout-step-contradiction: a step that waits for its decision is not run.
    const waiting = all
      .filter((s) => !unfresh.has(s.ticket) && held(s))
      .map((s) => `${stepName(s)}: it contradicts a decided card, and ${holds.get(s.ticket)!.decision} judges it`)
    const final = label.startsWith(FINAL_PREFIX)
    // One commit for the whole final run: its tests, its judge and the record of what passed.
    const on = tip ?? (await mainLineTip(repo, mainLine).catch(() => undefined))
    const h = steps.length
      ? await runHeldout(cwd, {
          ...limits,
          signal,
          run,
          steps,
          label,
          mainLine,
          tip: on,
          repo,
          after: after.id,
          unmerged: unmerged(),
          // #val-heldout-final-writers: one test writer per group of tickets, a few at once.
          writers: { perGroup: TICKETS_PER_WRITER, atOnce: WRITERS_AT_ONCE },
        })
      : { verdicts: [], costUsd: 0, reused: 0 }
    console.error(
      `held-out set: ${steps.length} step(s) on ${tip?.slice(0, 8) ?? mainLine}: ${h.reused} from bound tests, ${steps.length - h.reused} bound now`,
    )
    result.costUsd += h.costUsd
    // A run the merge loop cut short judged nothing: it records no result.
    if (signal.aborted) return false
    const byId = new Map(steps.map((s) => [s.id, s]))
    const red = h.verdicts.filter((v) => v.result === 'fail')
    const detailOf = new Map(red.map((v) => [v.id, v.detail]))
    for (const [id, d] of detailOf) seenDetail.set(id, d)
    // #val-heldout-final-sort: the judge reads every red step of the final run. It may rewrite or
    // drop a step, so the red steps and the steps not run are what it leaves.
    let failed = red.map((v) => byId.get(v.id)!)
    let groups: RedGroup[] | undefined
    let unrun: typeof h.verdicts = []
    if (final && failed.length && on) {
      const judged = await judgeFinal(cwd, {
        judge: judgeOf(signal),
        label,
        after: after.id,
        tip: on,
        mainLine,
        repo,
        red: await Promise.all(failed.map((x) => finalRed(x, detailOf.get(x.id) ?? '', on))),
        covered: coveredBy(failed),
        rerun: (again, at) =>
          runHeldout(cwd, {
            ...limits,
            signal,
            run,
            steps: again,
            label: at,
            mainLine,
            tip: on,
            repo,
            after: after.id,
            unmerged: unmerged(),
          }),
      })
      result.costUsd += judged.costUsd
      groups = judged.groups
      failed = judged.red
      unrun = judged.notRun
      for (const s of failed) byId.set(s.id, s)
      console.error(`  held-out judge: ${red.length} red step(s), ${failed.length} still red with ${groups.length} cause(s)`)
    }
    if (signal.aborted) return false
    // #val-heldout-unbuilt: a step through a capability that an unmerged ticket builds
    // is not run, and files nothing.
    const binderErrors = [
      ...stale,
      ...waiting,
      ...[...h.verdicts.filter((v) => v.result === 'binder-error'), ...unrun.filter((v) => v.result === 'binder-error')].map(
        (v) => `${stepName(byId.get(v.id)!)}: ${v.detail}`,
      ),
      ...[...h.verdicts, ...unrun]
        .filter((v) => v.result === 'unbuilt')
        .map(
          (v) => `${stepName(byId.get(v.id)!)}: it needs a capability that ${v.owner} builds, and ${v.owner} is not merged: ${v.detail}`,
        ),
    ]
    // #val-heldout-final-followup: each product group files its follow-ups.
    const followUps = groups?.length ? fileFinalFollowUps(groups, failed) : []
    const green = failed.length === 0 && binderErrors.length === 0
    const passed = h.verdicts.filter((v) => v.result === 'pass').map((v) => v.id)
    board('ticket.heldout', {
      id: after.id,
      green,
      ...(failed.length ? { failed: failed.map(stepName) } : {}),
      ...(followUps.length ? { followUps } : {}),
      ...(binderErrors.length ? { binderErrors } : {}),
      ...(groups?.length ? { groups } : {}),
      ...(final && on && passed.length ? { commit: on, passed } : {}),
    })
    result.heldout.push({ after: after.id, green, failed: failed.map(stepName), binderErrors, followUps, ...(groups ? { groups } : {}) })
    console.error(
      `  held-out evidence: ${green ? 'green' : `${failed.length} red, ${binderErrors.length} not run`}${followUps.length ? `; follow-up ${followUps.join(', ')}` : ''}; each step's output in ${relative(cwd, join(evidenceDir(cwd, run), label))}`,
    )
    return green
  }
  /** The steps of `red` that a follow-up of this run carries. */
  const coveredBy = (red: Step[]) =>
    coveredSteps(
      red,
      mine()
        .all.filter((t) => t.followUpOf && t.steps?.length)
        .map((t) => ({ steps: t.steps!, text: readTicketFile(cwd, t)?.whatToBuild, noBuilder: !!t.heldBy && !t.loopRun })),
    )
  /** #val-heldout-final-followup: one follow-up per group of red steps with a product cause,
   *  under the source ticket that owns most of the group's steps, and more than one when the
   *  steps do not fit in one ticket. It cites the cards of every source ticket in the group and
   *  carries the group's steps, so its merge gate runs them (stepGate). A step that a follow-up
   *  of this run already carried files nothing again. Returns the ids filed. */
  const fileFinalFollowUps = (groups: RedGroup[], red: Step[]): string[] => {
    const all = mine().all
    const covered = coveredBy(red)
    const byId = new Map(red.map((s) => [s.id, s]))
    const ids: string[] = []
    for (const f of finalFollowUps(
      groups,
      red.map((s) => ({ id: s.id, ticket: s.ticket, name: stepName(s) })),
      covered,
    )) {
      const steps = f.steps.map((id) => byId.get(id)!)
      const sources = [...new Set(steps.map((s) => s.ticket))].flatMap((id) => all.find((t) => t.id === id) ?? [])
      const of = sources.find((t) => t.id === f.source)
      if (of) ids.push(...stepFollowUps(of, steps, sources))
    }
    return ids
  }
  /** The follow-up tickets that carry `steps`, under `of`, with the cards and modules of
   *  `sources` and the checks of `of`. */
  const stepFollowUps = (of: Ticket, steps: Step[], sources: Ticket[], blockedBy?: string[]): string[] => {
    const parsed = sources.flatMap((t) => readTicketFile(cwd, t) ?? [])
    const own = readTicketFile(cwd, of)
    return fileFollowUps(graph(), cwd, {
      run,
      of,
      steps,
      cites: [...new Set(parsed.flatMap((p) => p.cites))],
      checks: own ? ticketChecks(own) : [],
      touches: [...new Set(parsed.flatMap((p) => p.touches ?? []))],
      blockedBy,
      boardPath,
    })
  }
  /** #val-heldout-own-leaves: a product fault that a ticket's build finds never holds the ticket.
   *  Its step goes into a follow-up that waits for the ticket to merge. */
  const ownFollowUp = (source: string, step: Step, detail: string): string | undefined => {
    const of = mine().all.find((t) => t.id === source)
    if (!of) return undefined
    seenDetail.set(step.id, detail)
    return stepFollowUps(of, [step], [of], [source])[0]
  }
  /** #st-heldout-followup-gate: the merge gate of a follow-up that carries red steps runs those
   *  steps, and only those, on the temporary tree. A step that ran and is red sends the ticket
   *  back to the builder, with the step's text and what the binder saw. A step not run does not
   *  block the merge. */
  const stepGate = (t: Ticket): GateStage | undefined => {
    const own = t.followUpOf && t.steps?.length ? readSteps(cwd, run).filter((s) => t.steps!.includes(s.id)) : []
    if (!own.length) return undefined
    return async (commit) => {
      console.error(`  held-out gate: ${own.length} step(s) of ${t.id} on ${commit.slice(0, 8)}...`)
      const h = await runHeldout(cwd, {
        ...limits,
        signal: opts.signal,
        run,
        steps: own,
        label: `gate-${t.id.split('/').pop()}`,
        mainLine,
        tip: commit,
        repo,
        after: t.id,
        unmerged: unmerged(),
      })
      result.costUsd += h.costUsd
      const red = h.verdicts.filter((v) => v.result === 'fail')
      if (!red.length) return undefined
      const text = (id: string) => own.find((s) => s.id === id)!.text
      return {
        cmd: `held-out step ${red.map((v) => v.id).join(', ')}`,
        code: 1,
        tail: red.map((v) => `${text(v.id)}\n\nWhat the binder saw: ${v.detail}`).join('\n\n'),
      }
    }
  }
  let rechecked = false
  let held = false
  const end = (e: RunEnd, detail?: string) => {
    result.end = e
    if (detail) result.detail = detail
    const g = graph()
    result.proposals = mine().all.flatMap((t) =>
      proposalsOf(g, t).map((n) => ({ card: n.id, title: n.title, ticket: t.id, pending: !!n.proposed })),
    )
    for (const p of result.proposals)
      console.error(`proposed by ${p.ticket}: #${p.card} ${p.title}${p.pending ? ' — waits for a person' : ''}`)
    if (held) {
      // #build-column-live: a stopped loop builds nothing, so no ticket stays in building or
      // merging. Every path that ends a held loop comes through here, after its builds settled.
      const reason = `the merge loop stopped: ${e}${detail ? ` — ${detail}` : ''}`
      for (const t of mine().all) {
        if (t.column === 'building' || t.column === 'merging') board('ticket.moved', { id: t.id, to: 'ready', reason, loopStop: e })
      }
      const pending = result.proposals.filter((p) => p.pending).map((p) => p.card)
      board('run.ended', { run, end: e, ...(pending.length ? { proposals: pending } : {}), ...(detail ? { detail } : {}) })
    }
    return result
  }
  const mine = () => {
    const b = foldBoard(readBoard(boardPath))
    const cols = columns(b)
    const pick = (c: keyof typeof cols) => cols[c].filter((t) => t.run === run)
    return { all: [...b.tickets.values()].filter((t) => t.run === run && !t.archived), pick }
  }

  if (mine().all.length === 0) return end('error', `no tickets of run "${run}" on the board`)
  // #werk-base-branch: every build starts from the main line and every merge moves it.
  try {
    await mainLineTip(repo, mainLine)
  } catch (e) {
    return end('error', e instanceof Error ? e.message : String(e))
  }
  // #werk-loop-tier, #st-tier-default: every run records its tier at its start, and in v0 the
  // tier is always feature, so every gate waits for a person.
  board('run.tier', { run, tier: 'feature' })

  /** #val-heldout-g2: every ticket is merged and every held-out step is green. G2 opens and
   *  the run stops until a person passes it with `werk gate <run> approve`. The gate keeps
   *  the run's key and records the main line's tip. */
  const g2 = async (reason: string) => {
    let tip: string
    try {
      tip = await mainLineTip(repo, mainLine)
    } catch (e) {
      return end('error', e instanceof Error ? e.message : String(e))
    }
    const gate = foldBoard(readBoard(boardPath)).runs.get(run)?.gates.G2
    if (gate?.passed === tip) return end('done', `G2 passed for ${tip.slice(0, 8)}`)
    if (gate?.waiting !== tip) board('gate.waiting', { run, gate: 'G2', tip, reason })
    return end('gate', `G2 waits for a person: werk gate ${run} approve --actor you`)
  }

  // One `werk run` holds a run. This run acts on the triggers of its tickets
  // (#ui-board-control).
  const holder = runHolder(foldBoard(readBoard(boardPath)), run, alive)
  if (holder !== undefined && holder !== process.pid) return end('error', `werk run ${run} is already running (pid ${holder})`)
  // #pipe-stamp: the pipeline code that runs this run.
  const stamp = await pipelineStamp(WERK_ROOT, join(cwd, '.werk', 'stamps'))
  board('run.started', { run, pid: process.pid, ...(stamp ? { stamp } : {}) })
  held = true

  const building = new Map<string, { ac: AbortController; done: Promise<void> }>()
  /** A stop that is not one ticket's: an error the run cannot place on a ticket. */
  let stuck: string | undefined
  /** #build-watchdog: per ticket, the builds of this run that ended on failures outside its code. */
  const outsideEnds = new Map<string, number>()
  /** #build-run-budget: the run said once that its budget is spent. */
  let budgetSaid = false
  /** #build-full-suite-main: the full run on the main line in flight. One at a time: the merges
   *  made while it runs are covered by the next one. */
  let fullSuite: Promise<void> | undefined
  /** #build-run-monitor: the session that judges a finding, one at a time. No build or merge
   *  waits for it. */
  let judging: Promise<void> | undefined
  /** The findings whose judgement broke: not tried again by this process. */
  const broken = new Set<string>()
  const settle = () =>
    Promise.allSettled([...[...building.values()].map((b) => b.done), ...(fullSuite ? [fullSuite] : []), ...(judging ? [judging] : [])])
  /** The checks of the run's merged tickets, and of the earlier ones on the board. */
  const doneChecks = () =>
    [...foldBoard(readBoard(boardPath)).tickets.values()]
      .filter((t) => t.column === 'done' && !t.archived)
      .flatMap((t) => {
        const parsed = readTicketFile(cwd, t)
        return parsed ? ticketChecks(parsed) : []
      })
  /** Every test on the main line at a merged commit. Red goes to the run monitor, which files a
   *  ticket for the red main line. */
  const runFullSuite = async (due: { ticket: string; commit: string }) => {
    const signal = opts.signal ? AbortSignal.any([opts.signal, heldoutStop.signal]) : heldoutStop.signal
    const since = Date.now()
    const note = (o: Pick<BoardEventMap['run.full-suite'], 'failed' | 'checks' | 'followUp' | 'error'>) =>
      board('run.full-suite', { run, ...due, ms: Date.now() - since, ...o })
    try {
      // Every test check the project has passed so far, from the checks of its done tickets,
      // and each static check that was red at a merge (#build-merge-red), so that one new run
      // on the tip decides whether the line is red.
      const merged = sinceFullRun(readBoard(boardPath), mine().all)
      const checks = [...new Set([...fullSuiteChecks(doneChecks()), ...merged.failed.filter(isStaticCheck)])]
      const at = due.commit.slice(0, 8)
      console.error(`every test on ${mainLine} at ${at}: ${checks.join(', ')}`)
      board('run.full-suite.started', { run, ...due })
      const dir = join(cwd, '.werk', 'runs', `${run.replace(/[^A-Za-z0-9_.-]+/g, '-')}-main`)
      const results = await fullRun(repo, due.commit, checks, { dir, timeoutMs: opts.checkTimeoutMs, signal })
      signal.throwIfAborted()
      // The builders are told how long each check took here (#build-check-time-hard), and the
      // monitor reads the same times (#build-run-monitor). A tree that did not install ran
      // nothing.
      const times = results.flatMap((c) => {
        if (!c.ms) return []
        const slow = slowTestsIn(c.output ?? '')
        const marks = {
          ...(c.limit ? { limit: true as const } : {}),
          ...(c.silent ? { silent: true as const } : {}),
          ...(c.left ? { left: c.left } : {}),
          ...(c.file ? { file: relative(cwd, c.file) } : {}),
        }
        return [{ cmd: c.cmd, ms: c.ms, ok: c.ok, ...marks, ...(slow.length ? { slow } : {}), ...(c.flaky ? { flaky: c.flaky } : {}) }]
      })
      const failed = results.filter((c) => !c.ok)
      if (!failed.length) return void note({ failed: [], checks: times })
      const names = failed.map((c) => c.cmd)
      const source = mine().all.find((t) => t.id === due.ticket)
      const followUp = source
        ? repairRedMain(monitor, {
            full: { run, ...due, ms: Date.now() - since, failed: names, checks: times },
            failed,
            covered: merged.covered,
            ticket: readTicketFile(cwd, source) ?? { cites: [], touches: [] },
          })
        : undefined
      note({ failed: names, checks: times, ...(followUp ? { followUp } : {}) })
      console.error(`  ${mainLine} is red at ${at} (${names.join(', ')}): ${followUp ? `follow-up ${followUp}` : 'no new ticket'}`)
    } catch (e) {
      // A stopped run records nothing, so the next one runs the suite on this commit.
      if (signal.aborted) return
      const error = e instanceof Error ? e.message : String(e)
      note({ failed: [], error })
      console.error(`  every test on ${mainLine} did not run: ${error}`)
    }
  }
  const judge = (finding: Finding) => {
    const signal = opts.signal ? AbortSignal.any([opts.signal, heldoutStop.signal]) : heldoutStop.signal
    judging = judgeFinding(monitor, finding, doneChecks, { timeoutMs: opts.passTimeoutMs, silenceMs: heldoutSilenceMs, signal })
      .then((usd) => {
        result.costUsd += usd
      })
      .catch((e) => {
        broken.add(finding.key)
        console.error(`  run monitor failed: ${e instanceof Error ? e.message : String(e)}`)
      })
      .finally(() => {
        judging = undefined
        unseen = true
      })
  }
  /** #build-stuck-park: the ticket stops, with its reason; what needs it waits behind it. */
  const park = (id: string, why: string) => {
    board('ticket.moved', { id, to: 'blocked', reason: `stuck: ${why}`, check: STUCK_HOLD })
    console.error(`  parked ${id}: ${why}`)
  }
  /** End every build in flight: the run stops for a reason that is not theirs. */
  const stopAll = () => {
    for (const b of building.values()) b.ac.abort()
    heldoutStop.abort()
  }

  /** One build and its step author. Its own abort lets a person's stop end this build only. */
  const startOne = (next: Ticket, left: number) => {
    const ac = new AbortController()
    const signal = opts.signal ? AbortSignal.any([opts.signal, ac.signal]) : ac.signal
    const { startFrom, resolveFrom, lastFailure } = resumeOf(next)
    console.error(`building ${next.id}, ${left} pass(es) left${resolveFrom ? ', resolving a conflict' : ''}...`)
    const done = (async () => {
      const g = graph()
      // #val-heldout-steps: the step author starts with the builder, from the same brief. A
      // follow-up carries steps that exist already, so it gets no author.
      const parsed = readTicketFile(cwd, next)
      const authoring =
        !next.followUpOf && !next.monitor && parsed && !existsSync(stepsFile(cwd, run, next.id))
          ? authorSteps(cwd, {
              ...limits,
              signal,
              run,
              ticketId: next.id,
              brief: authorBrief(parsed, g, next.id),
            })
          : undefined
      // #val-heldout-own: the ticket's own steps run in its own build, once its author wrote them.
      const stepsGate =
        next.followUpOf || next.monitor
          ? undefined
          : ownStepsGate(cwd, {
              ...limits,
              signal,
              run,
              repo,
              ticketId: next.id,
              steps: async () => {
                await authoring
                // #val-heldout-fresh: steps written from an older card are rewritten first; a
                // ticket whose steps could not be rewritten runs none of them.
                const unfresh = await freshen(signal, next.id)
                if (unfresh.has(next.id)) return []
                // A step that a follow-up already carries is filed once: no later build of the
                // ticket runs it.
                const judged = readJudged(cwd, run)
                return readSteps(cwd, run).filter((s) => s.ticket === next.id && !judged[stepPrint(s)]?.followUp)
              },
              unmerged: () => unmerged().filter((t) => t.id !== next.id),
              cost: (usd) => (result.costUsd += usd),
              // #val-heldout-own-leaves: a step red twice goes to the judge.
              judge: ({ report, ...x }) => {
                const text = reportText(report)
                return settleStep(judgeOf(signal), {
                  ...x,
                  ...(text ? { report: text } : {}),
                  followUp: (step) => ownFollowUp(next.id, step, x.output.slice(-OUTPUT_TAIL)),
                })
              },
            })
      const buildP = build(cwd, g, next.id, {
        ...opts,
        repo,
        signal,
        cap: left,
        startFrom,
        resolveFrom,
        lastFailure,
        ...(stepsGate ? { stepsGate } : {}),
      })
      const [r, steps] = await Promise.all([buildP, authoring])
      if (steps) {
        result.costUsd += steps.costUsd
        board('ticket.steps', {
          id: next.id,
          count: steps.count,
          ...(steps.file ? { file: steps.file.slice(cwd.length + 1) } : {}),
          ...(steps.error ? { error: steps.error } : {}),
        })
        console.error(`  step author: ${steps.error ?? `${steps.count} step(s)`}`)
      }
      result.costUsd += r.costUsd
      result.builds.push({ ticket: r.ticket, result: r.result, passes: r.passes, branch: r.branch, loopRun: r.loopRun })
      // Stopped: the whole run, or a person's stop on this ticket. Neither is stuck.
      // #build-watchdog: a build that spent its free passes parks at once: built again, the
      // same loop would repeat the same failures. A git failure under load is built again once
      // the machine is healthy, and a second one in the run parks the ticket. The run never
      // stops for either.
      if (r.outside === 'passes')
        park(next.id, `the build spent its free passes on failures outside its code: ${r.detail ?? r.error ?? r.result}`)
      else if (r.outside === 'git') {
        const n = (outsideEnds.get(next.id) ?? 0) + 1
        outsideEnds.set(next.id, n)
        if (n > MAX_GIT_ENDS) park(next.id, `${n} builds ended on a git failure under load, the last: ${r.error ?? r.result}`)
        else {
          console.error(
            `  ${next.id}: the build ended on failures outside its code (${r.error ?? r.result}); it builds again on a healthy machine`,
          )
          // #build-machine-healthy: the board shows the wait; a stop of the run or of this ticket ends it.
          board('run.machine.waiting', { run, id: next.id })
          const healthy = await waitHealthy(signal)
          board('run.machine.healthy', { run, id: next.id, ...(healthy ? {} : { stopped: true as const }) })
        }
      }
      // A main line that is gone is the run's fault, not the ticket's: no build can start.
      else if (r.result === 'refused' && /no main line/.test(r.error ?? '')) stuck ??= `${next.id}: refused: ${r.error}`
      // A ticket a person archived or moved while it waited is no fault at all.
      else if (r.result === 'refused' && /archived|is in \w+, not ready/.test(r.error ?? '')) return
      // #build-watchdog: a build that broke parks its own ticket; the rest of the run goes on.
      else if (r.result === 'refused' || r.result === 'error') park(next.id, `the build broke: ${r.error ?? r.result}`)
      else if (r.result !== 'green' && r.result !== 'stopped') {
        // #build-run-digest: the park says which budget ran out, or which question stands.
        const why = `${r.result}${r.detail ? `: ${r.detail}` : r.error ? `: ${r.error}` : ''}`
        park(next.id, why)
        await diagnose(next, why)
      }
    })()
      .catch((e) => {
        // #build-watchdog: an error the build did not catch parks its ticket, not the run.
        park(next.id, `the build broke: ${e instanceof Error ? e.message : String(e)}`)
      })
      .finally(() => {
        building.delete(next.id)
        unseen = true
      })
    return { ac, done }
  }

  for (;;) {
    if (opts.signal?.aborted) {
      await settle()
      return end('stopped')
    }
    const { pick } = mine()

    // #build-full-suite-main: after a merge, every test runs on the main line. No build or
    // merge waits for it.
    if (!fullSuite) {
      const due = uncheckedMerge(readBoard(boardPath), mine().all)
      if (due)
        fullSuite = runFullSuite(due).finally(() => {
          fullSuite = undefined
          unseen = true
        })
    }

    // #build-run-monitor: a fault of the monitor itself never stops the run.
    if (unseen) {
      unseen = false
      try {
        const finding = lookAtRun(monitor, doneChecks).find((f) => !broken.has(f.key))
        if (finding && !judging) judge(finding)
      } catch (e) {
        console.error(`  run monitor failed: ${e instanceof Error ? e.message : String(e)}`)
      }
    }

    // A building ticket that went back to ready: end that build, not the run. An archive needs
    // no check here: the builder loop reads the board and ends its own build
    // (#build-archive-ends).
    for (const [id, b] of building) {
      const t = mine().all.find((x) => x.id === id)
      if (t && t.column === 'ready') b.ac.abort()
    }

    // An agent's move between blocked and ready always states its reason (#ui-board-control).
    // A ticket that a failed set check holds stays, done blockers or not (#build-parallel).
    const unblocked = pick('blocked').filter((t) => t.openBlockers.length === 0 && !t.heldBy)
    for (const t of unblocked) {
      board('ticket.moved', { id: t.id, to: 'ready', reason: `every ticket it needs is merged: ${t.blockedBy.join(', ')}` })
    }
    if (unblocked.length) continue

    // #build-run-budget: past the run's budget, no new build starts.
    const overBudget = opts.budgetUsd !== undefined && result.costUsd >= opts.budgetUsd
    // #build-run-monitor: while the repair of a red main line goes on, no other ticket merges.
    const redHeld = holdsMerges(mine().all, (id) => building.has(id), !stuck && !overBudget)
    const merging = nextToMerge(pick('merging'), redHeld)
    if (merging) {
      const parsed = readTicketFile(cwd, merging)
      if (!parsed) return end('error', `no readable ticket file at ${merging.file}`)
      const branch = `werk-build/${merging.loopRun}`
      console.error(`merging ${merging.id} (${branch}) into ${mainLine}...`)
      let m: MergeResult
      const step = mergeStep(cwd, pipelinePath, merging)
      try {
        m = await mergeTicket(repo, {
          branch,
          ticket: merging.id,
          title: merging.title,
          checks: ticketChecks(parsed),
          mainLine,
          checkTimeoutMs: opts.checkTimeoutMs,
          signal: opts.signal,
          check: step.check,
          gate: stepGate(merging),
          allTests: merging.redMain,
        })
      } catch (e) {
        step.ended('error')
        stopAll()
        await settle()
        return end('error', e instanceof Error ? e.message : String(e))
      }
      step.ended(
        m.green ? 'green' : 'checkoutBlocked' in m ? 'checkout-blocked' : m.conflict ? 'conflict' : 'red',
        m.green || 'checkoutBlocked' in m ? undefined : m.code,
      )
      if (opts.signal?.aborted) {
        await settle()
        return end('stopped')
      }
      if ('checkoutBlocked' in m) {
        // Not the ticket's fault: no red merge is recorded. The stop returns it to ready, and
        // the next loop builds it on from its own branch (#build-column-live).
        const detail = `${merging.id} is green, but ${mainLine} is checked out at ${m.checkout} and the fast-forward to ${m.commit.slice(0, 8)} failed: ${m.detail}`
        result.merges.push({ ticket: merging.id, green: false, detail })
        console.error(`  ${detail}`)
        stopAll()
        await settle()
        return end('checkout', detail)
      }
      if (m.green) {
        const failedChecks = m.failed?.map((c) => c.cmd) ?? []
        // #build-flaky-ticket: the red tests stay on the record, so that a green full run on
        // this commit shows them flaky. A check that could not judge the code names none.
        const red = (m.failed ?? []).filter((c) => !c.infra).map((c) => ({ cmd: c.cmd, tests: redTestsIn(c.output ?? '') }))
        board('ticket.merge', {
          id: merging.id,
          green: true,
          commit: m.commit,
          branch,
          ...(failedChecks.length ? { failedChecks } : {}),
          ...(red.length ? { red } : {}),
        })
        board('ticket.moved', { id: merging.id, to: 'done' })
        unseen = true
        result.merges.push({ ticket: merging.id, green: true, commit: m.commit })
        console.error(`  merged: ${mainLine} is at ${m.commit.slice(0, 8)}`)
        rechecked = false
        // #build-merge-red: the full run on the main line runs the red checks once more, and the
        // run monitor files one ticket when they are still red (#build-run-monitor).
        if (failedChecks.length) console.error(`  red checks (${failedChecks.join(', ')}): the full run on ${mainLine} runs them again`)
        // #pipe-visual-before: the screens this ticket took are the main line's screens now.
        if (merging.loopRun) keepMainShots(join(cwd, '.werk', 'runs', merging.loopRun))
        // #val-heldout-own: a ticket's own steps ran in its build. The whole set runs once, as
        // evidence for the digest, when the run ends; no merge waits for it or files from it.
      } else {
        const conflict = !!m.conflict
        unseen = true
        // A refusal for a red check names every red check for the next builder.
        const redChecks = redChecksOf(m.checks)
        board('ticket.merge', {
          id: merging.id,
          green: false,
          branch,
          cmd: m.cmd,
          code: m.code,
          detail: m.tail,
          ...(redChecks.some((c) => c.cmd === m.cmd) ? { checks: redChecks } : {}),
          ...(conflict ? { conflict } : {}),
        })
        // #build-conflict: the next build merges the tip into the ticket's branch (resumeOf), so
        // its work is kept. A conflict gets a pass back (passesLeft); a red check does not.
        const why = conflict
          ? `conflicts with the main line: ${m.cmd} (exit ${m.code})`
          : `red on the merged tree, ${mainLine} did not move: ${m.cmd} (exit ${m.code})`
        board('ticket.moved', { id: merging.id, to: 'building', reason: why })
        result.merges.push({ ticket: merging.id, green: false, detail: `${m.cmd} (exit ${m.code})` })
        console.error(`  ${conflict ? 'conflict' : 'red'}: ${m.cmd} (exit ${m.code}); back to building`)
        const streak = mine().all.find((t) => t.id === merging.id)?.conflictStreak ?? 0
        if (streak >= CONFLICT_LIMIT) park(merging.id, `its merge conflicted ${streak} times in a row`)
      }
      continue
    }

    // #build-parallel: up to RUN_PARALLEL builds at once, in the order nextToBuild gives,
    // and never two that touch a module in common. The module names come from the ticket
    // files, which a later plan may rewrite. No new build starts once one is stuck.
    if (overBudget && !budgetSaid) {
      budgetSaid = true
      console.error(`the run spent $${result.costUsd.toFixed(2)} of its $${opts.budgetUsd!.toFixed(2)} budget: no new build starts`)
    }
    if (!stuck && !overBudget) {
      // #build-parallel-load: a second or third build waits while the machine is busy.
      while (canStartBuild(building.size, RUN_PARALLEL, isBusy())) {
        const touches = (t: Ticket) => readTicketFile(cwd, t)?.touches ?? []
        const next = nextToBuild(mine().all, (id) => building.has(id), touches)
        if (!next) break
        // #st-build-run-cap: the ticket's retry cap bounds the trips between the builder and
        // the merge queue. Each build gets what is left of it.
        const left = passesLeft(next, opts.cap)
        if (left <= 0) {
          park(next.id, `it used its cap of ${opts.cap} passes`)
          await diagnose(next, `it used its cap of ${opts.cap} passes`)
          continue
        }
        building.set(next.id, startOne(next, left))
      }
    }
    if (building.size) {
      // Wake when a build ends, or to see a person's trigger or stop.
      await Promise.race([...[...building.values()].map((b) => b.done), sleep(POLL_MS)])
      continue
    }
    // #build-full-suite-main: the run ends only when every test ran on its last merge. A red
    // one files a ticket, so the loop goes round again.
    if (fullSuite) {
      await Promise.race([fullSuite, sleep(POLL_MS)])
      continue
    }
    // #build-run-monitor: a finding under judgement still files its ticket, which this run builds.
    if (judging) {
      await Promise.race([judging, sleep(POLL_MS)])
      continue
    }
    if (stuck) return end('stuck', stuck)

    // #val-heldout-own: the whole held-out set runs once on the final tree, as evidence for the
    // digest. Its product groups file follow-ups (#val-heldout-final-followup): the loop goes on
    // and builds them, and each green merge runs the set again on the new tip.
    if (heldoutSteps().length && pick('done').length && !rechecked) {
      rechecked = true
      // The result belongs to the last merge, so lastHeldout finds it on the tip.
      const lastId = lastMerged(readBoard(boardPath), mine().all)
      const after = mine().all.find((t) => t.id === lastId) ?? pick('done').at(-1)!
      await heldout(after, `${FINAL_PREFIX}${Date.now()}`)
      continue
    }
    return finish()
  }

  /** #build-run-digest: nothing can build or merge any more. The run waited for no person on
   *  the way, and it waits now only at G2: one review places every decision the agents made in
   *  the map as proposals (#build-agent-decisions), and the digest says what merged, what is
   *  parked and why, and what the held-out set showed. */
  async function finish(): Promise<RunResult> {
    const logPath = opts.logPath ?? paths.log
    // #build-run-review: the review places the run's decisions and reworks its proposed cards
    // before the digest is written and before G2 opens. A review that fails does not stop the
    // run: the digest says it did not run, and names the decisions that still wait.
    const reviewed = await reviewRun(cwd, {
      run,
      tickets: mine().all,
      logPath,
      boardPath,
      pipelinePath,
      code: repo,
      timeoutMs: opts.reviewTimeoutMs ?? REVIEW_TIMEOUT_MS,
      signal: opts.signal,
    }).catch(
      (e): Awaited<ReturnType<typeof reviewRun>> => ({
        outcome: { ran: false, why: e instanceof Error ? e.message : String(e) },
        costUsd: 0,
      }),
    )
    if (reviewed) {
      result.costUsd += reviewed.costUsd
      console.error(
        reviewed.outcome.ran
          ? `  decision review: ${reviewed.outcome.result.groups.reduce((n, g) => n + g.cards.length, 0)} proposed card(s) in ${reviewed.outcome.result.groups.length} group(s)`
          : `  decision review did not run to an end: ${reviewed.outcome.why}`,
      )
    }
    if (reviewed && opts.signal?.aborted) return end('stopped')
    const all = mine().all
    const d = digestOf({
      run,
      review: reviewed?.outcome,
      tickets: all,
      events: readBoard(boardPath),
      passes: foldPasses(readPipeline(pipelinePath)),
      heldout: lastHeldout(readBoard(boardPath), all),
      behind: (id) => dependentsOf(all, id).filter((x) => all.find((t) => t.id === x)?.column !== 'done'),
    })
    mkdirSync(join(cwd, '.werk', 'runs'), { recursive: true })
    writeFileSync(join(cwd, '.werk', 'runs', `${run.replace(/[^A-Za-z0-9_.-]+/g, '-')}-digest.md`), d.text)
    board('run.digest', { run, ...d })
    console.error(d.text)
    // #build-full-suite-main: a person must not pass the gate with a red main line unseen.
    const last = readBoard(boardPath).findLast(
      (e) => e.type === 'run.full-suite' && (e.payload as BoardEventMap['run.full-suite']).run === run,
    )
    const red = (last?.payload as BoardEventMap['run.full-suite'] | undefined)?.failed ?? []
    return g2(
      `${d.merged} merged, ${d.parked} parked, ${d.decisions} decision(s) by agents${d.questions ? `, ${d.questions} open question(s)` : ''}${budgetSaid ? '; the run budget stopped new builds' : ''}${red.length ? `; ${mainLine} is red: ${red.join(', ')}` : ''}`,
    )
  }
}

function specStories(cwd: string, run: string, t: ParsedTicket): string[] {
  const path = join(cwd, '.werk', 'specs', `${run}.md`)
  return existsSync(path) ? storyLines(readFileSync(path, 'utf8'), t.stories) : []
}

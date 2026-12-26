/**
 * A replay run — #ms-replay. It builds every ticket of the replay set under one variant, each
 * ticket a number of times, and appends one record per attempt to the pipeline log.
 *
 * Each attempt is isolated from the project and from every other attempt:
 *
 *   - Its own folder holds a copy of the decision log up to the ticket's frozen line, a board
 *     with only this ticket on it, the ticket's file, spec and held-out steps, and its own
 *     pipeline log. The build writes there, so no replay reaches the project's board, map or
 *     production measures.
 *   - It builds from the ticket's starting commit: a branch made at that commit is the build's
 *     main line, and the build works in a worktree of its own. Nothing merges: the build's
 *     branch and the start branch are deleted when the attempt ends, and the real main line
 *     never moves.
 *   - A green attempt is checked against the ticket's held-out set on its own candidate: each
 *     red step is an escape found in the held-out set (#ms-outcome-escape). See `escapesOf`.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { build as realBuild, FINAL_GATES, type BuildOptions, type BuildResult } from './build.ts'
import { fold } from './fold.ts'
import { readSteps, runHeldout as realHeldout } from './heldout.ts'
import type { StepVerdict } from './heldout-text.ts'
import { readEvents } from './log.ts'
import { ownStepsGate } from './own-steps.ts'
import { readPipeline, appendPipeline } from './pipeline.ts'
import { paths } from './project.ts'
import { runGit } from './prototype.ts'
import type { InflightWatch } from './prototype.ts'
import { attemptRecord, type FinalGateName, type ReplayAttempt, type ReplayTicket, type Variant, type VariantSettings } from './replay.ts'
import { HELDOUT_SILENCE_MS } from './run.ts'

export type ReplayDeps = { build?: typeof realBuild; heldout?: typeof realHeldout }

export type ReplayRunOptions = {
  replay: string
  variant: Variant
  tickets: ReplayTicket[]
  attempts: number
  /** The target repository: the starting commits live here. */
  repo: string
  /** Where each attempt's record goes. The project's pipeline log when not given. */
  pipelinePath?: string
  /** The decision log each attempt's copy is cut from. The project's when not given. */
  logPath?: string
  /** The folder of the run's attempt folders. */
  dir: string
  signal?: AbortSignal
  /** How the overseer tells a working tool call from a frozen one. None: no in-flight watch. */
  probe?: InflightWatch['probe']
  heldoutSilenceMs?: number
  deps?: ReplayDeps
  onAttempt?: (r: ReplayAttempt) => void
}

const slug = (s: string) => s.replace(/[^A-Za-z0-9_.-]+/g, '-')

const GATES: Record<FinalGateName, (typeof FINAL_GATES)[number]> = { review: FINAL_GATES[0], visual: FINAL_GATES[1] }

/** The build options a variant gives. Only settings the build already takes. */
export function buildOptionsOf(s: VariantSettings, probe?: InflightWatch['probe']): Omit<BuildOptions, 'repo' | 'signal'> {
  return {
    cap: s.cap,
    passTimeoutMs: s.passTimeoutSec * 1000,
    silenceMs: s.silenceSec * 1000,
    checkTimeoutMs: s.checkTimeoutSec * 1000,
    overseer: {
      asks: s.asks,
      progressMs: s.progressSec * 1000,
      classifyTimeoutMs: s.classifyTimeoutSec * 1000,
      ...(probe ? { inflight: { probe, flatMs: s.inflightSec * 1000, everyMs: 5000 } } : {}),
    },
    ...(s.moneyCeilingUsd !== undefined ? { moneyCeilingUsd: s.moneyCeilingUsd } : {}),
    ...(s.finalGates ? { finalGates: s.finalGates.map((n) => GATES[n]) } : {}),
  }
}

const jsonl = (rows: unknown[]) => rows.map((r) => JSON.stringify(r) + '\n').join('')

/** Write the attempt's folder: the map up to the frozen line, a board with this ticket alone,
 *  and the ticket's frozen files. */
function writeAttemptFolder(dir: string, t: ReplayTicket, repo: string, logPath: string) {
  const werk = join(dir, '.werk')
  const num = t.ticket.split('/').pop()!
  const file = join('.werk', 'tickets', t.run, `${num}.md`)
  mkdirSync(join(werk, 'tickets', t.run), { recursive: true })
  mkdirSync(join(werk, 'specs'), { recursive: true })
  mkdirSync(join(werk, 'heldout', t.run), { recursive: true })
  const log = readEvents(logPath).filter((e) => e.seq <= t.logSeq)
  writeFileSync(join(werk, 'log.jsonl'), jsonl(log))
  writeFileSync(join(dir, file), t.text)
  if (t.spec) writeFileSync(join(werk, 'specs', `${t.run}.md`), t.spec)
  for (const [n, text] of Object.entries(t.steps)) writeFileSync(join(werk, 'heldout', t.run, `${n}.steps.md`), text)
  const at = new Date().toISOString()
  writeFileSync(
    join(werk, 'board.jsonl'),
    jsonl([
      { seq: 1, at, actor: 'agent', type: 'project.target', payload: { repo } },
      {
        seq: 2,
        at,
        actor: 'agent',
        type: 'ticket.planned',
        payload: { id: t.ticket, run: t.run, file, title: t.title, blockedBy: [], ...(t.followUpOf ? { followUpOf: t.followUpOf } : {}) },
      },
    ]),
  )
  return { log, werk }
}

/**
 * The held-out check of a green attempt, the replay's reading of an escape found in the
 * held-out set: the steps of the ticket and of its run's tickets merged before it run on the
 * attempt's own candidate, since the candidate never merges. A red step is one escape. An
 * attempt that did not end green runs no step: it has no candidate. The other three places of
 * an escape need a merge or a person, so a replay counts none of them.
 */
async function escapesOf(
  heldout: typeof realHeldout,
  dir: string,
  o: {
    t: ReplayTicket
    repo: string
    commit: string
    timeoutMs: number
    silenceMs: number
    pipelinePath: string
    signal?: AbortSignal
    inflight?: InflightWatch
  },
): Promise<{ verdicts: StepVerdict[]; costUsd: number }> {
  const steps = readSteps(dir, o.t.run)
  if (!steps.length) return { verdicts: [], costUsd: 0 }
  const h = await heldout(dir, {
    run: o.t.run,
    steps,
    timeoutMs: o.timeoutMs,
    silenceMs: o.silenceMs,
    sessionDir: join(dir, '.werk', 'runs', 'replay-heldout'),
    label: 'replay',
    tip: o.commit,
    repo: o.repo,
    after: o.t.ticket,
    pipelinePath: o.pipelinePath,
    unmerged: [],
    ...(o.signal ? { signal: o.signal } : {}),
    ...(o.inflight ? { inflight: o.inflight } : {}),
  })
  return { verdicts: h.verdicts, costUsd: h.costUsd }
}

/** One attempt of one ticket. Its record is appended to the pipeline log and returned. */
async function attempt(o: ReplayRunOptions, t: ReplayTicket, n: number): Promise<ReplayAttempt> {
  const build = o.deps?.build ?? realBuild
  const heldout = o.deps?.heldout ?? realHeldout
  const loopRun = `replay-${slug(o.replay)}-${slug(t.ticket)}-${n}`
  const dir = join(o.dir, `${slug(t.ticket)}-${n}`)
  const { log, werk } = writeAttemptFolder(dir, t, o.repo, o.logPath ?? paths.log)
  const pipelinePath = join(werk, 'pipeline.jsonl')
  const startBranch = `werk-replay/${loopRun}`
  const since = Date.now()
  const opts = buildOptionsOf(o.variant.settings, o.probe)
  const silenceMs = o.heldoutSilenceMs ?? HELDOUT_SILENCE_MS
  const inflight = opts.overseer?.inflight && { ...opts.overseer.inflight, flatMs: Math.max(opts.overseer.inflight.flatMs, silenceMs) }
  const limits = { timeoutMs: opts.passTimeoutMs, silenceMs, pipelinePath, signal: o.signal, inflight }
  let r: BuildResult
  let verdicts: StepVerdict[] | undefined
  let commit: string | undefined
  try {
    const made = await runGit(o.repo, ['branch', '-f', startBranch, t.start])
    if (made.code !== 0) throw new Error(`git could not make the start branch at ${t.start}: ${made.stderr.trim()}`)
    // #val-heldout-own: the ticket's own steps gate its build, as in a run.
    const own = readSteps(dir, t.run).filter((s) => s.ticket === t.ticket)
    const stepsGate =
      !t.followUpOf && own.length
        ? ownStepsGate(dir, {
            ...limits,
            run: t.run,
            ticketId: t.ticket,
            repo: o.repo,
            sessionDir: join(werk, 'runs', 'replay-own-steps'),
            steps: async () => own,
            unmerged: () => [],
            cost: () => {},
          })
        : undefined
    r = await build(dir, fold(log), t.ticket, {
      ...opts,
      repo: o.repo,
      mainLine: startBranch,
      loopRun,
      logPath: join(werk, 'log.jsonl'),
      boardPath: join(werk, 'board.jsonl'),
      pipelinePath,
      ...(o.signal ? { signal: o.signal } : {}),
      ...(stepsGate ? { stepsGate } : {}),
    })
    if (r.result === 'green' && r.branch) {
      commit = (await runGit(o.repo, ['rev-parse', r.branch])).stdout.trim() || undefined
      if (commit) verdicts = (await escapesOf(heldout, dir, { ...limits, t, repo: o.repo, commit })).verdicts
    }
  } catch (e) {
    r = { ticket: t.ticket, result: 'error', loopRun, passes: 0, costUsd: 0, error: e instanceof Error ? e.message : String(e) }
  } finally {
    // Nothing of an attempt stays in the target: not its start branch, not its build branch.
    await runGit(o.repo, ['branch', '-D', startBranch])
    await runGit(o.repo, ['branch', '-D', `werk-build/${loopRun}`])
  }
  const record = attemptRecord({
    replay: o.replay,
    variant: o.variant.name,
    settings: o.variant.settings,
    ticket: t.ticket,
    attempt: n,
    start: t.start,
    build: loopRun,
    result: r.result,
    passes: r.passes,
    ...(commit ? { commit } : {}),
    ms: Date.now() - since,
    ...(r.error ? { error: r.error } : {}),
    dir,
    events: readPipeline(pipelinePath),
    ...(verdicts ? { verdicts } : {}),
  })
  appendPipeline('replay.attempt', record, { path: o.pipelinePath ?? paths.pipeline })
  return record
}

/** Every ticket, `attempts` times, one attempt at a time. A stop ends the run between attempts. */
export async function runReplay(o: ReplayRunOptions): Promise<ReplayAttempt[]> {
  const out: ReplayAttempt[] = []
  for (const t of o.tickets) {
    for (let n = 1; n <= o.attempts; n++) {
      if (o.signal?.aborted) return out
      const r = await attempt(o, t, n)
      out.push(r)
      o.onAttempt?.(r)
    }
  }
  return out
}

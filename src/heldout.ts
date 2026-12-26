/**
 * The held-out set. See #lp-prod-heldout, #st-validate-heldout.
 *
 * Three parts, each its own agent, none of them the builder:
 *
 *   - The step author (#lp-heldout-author) writes Given/When/Then steps (#lp-heldout-steps)
 *     from the ticket's brief, while the builder builds. It gets no tools: it cannot read the
 *     code, and the steps it answers with are stored by this file in .werk/heldout/<run>/,
 *     outside every worktree a builder works in.
 *   - The binder (#lp-heldout-binder) turns a step of the run's merged tickets
 *     (#st-heldout-merged-only) into a test on the merged tree, once (#val-heldout-bind-new):
 *     it binds only the steps with no bound test for their current text. The kept bound tests of
 *     the other steps run with no agent. Each step reports pass, fail (a missing feature), or binder-error.
 *     It works in a throwaway worktree; its tests never reach the main line. A binder that
 *     changes a file outside its test directory has fitted the code to the test, so its whole
 *     report is void.
 *   - A failed step files a follow-up ticket whose text holds that step, word for word, and
 *     no other step and no test code (#lp-heldout-feedback).
 *
 * Each steps file records the version of each card it was written from. Before a run, the
 * step author rewrites or drops the steps of a ticket whose source card changed since
 * (#st-heldout-step-fresh).
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, relative } from 'node:path'
import { appendBoard } from './board.ts'
import { appendPipeline } from './pipeline.ts'
import { paths } from './project.ts'
import { fileStepFollowUp } from './follow-up.ts'
import type { Ticket } from './board.ts'
import {
  authorPrompt,
  binderPrompt,
  BOUND_DIR,
  changedPaths,
  BASE_VAR,
  COMMANDS_FILE,
  VERDICTS_FILE,
  keptAfter,
  keptAfterRebind,
  keptDir,
  KEPT_FILE,
  parseCommands,
  parseRebound,
  REBOUND_FILE,
  testFiles,
  type Kept,
  parseKept,
  parseReds,
  redsFile,
  reviewPrompt,
  splitBound,
  changedSources,
  contradictionPrompt,
  diagnosisPrompt,
  parseDiagnosis,
  followUpText,
  heldoutDir,
  holdFile,
  NO_STEPS,
  parseContradictions,
  parseSteps,
  parseVerdicts,
  rewritePrompt,
  SETUP_FILE,
  sourcesFile,
  stepsFile,
  ticketNum,
} from './heldout-text.ts'
import { textPrint } from './ticket-watch.ts'
import type { Diagnosis, Hold, RedStep, Reds, Step, StepVerdict, Unmerged } from './heldout-text.ts'
import { MAIN_LINE, mainLineTip } from './merge.ts'
import { installDependencies, runCheck } from './loop.ts'
import { startEvidence } from './heldout-evidence.ts'
import { SHOTS_ENV } from './visual.ts'
import { runGit, runHeadless } from './prototype.ts'
import type { HeadlessResult, InflightWatch } from './prototype.ts'
import type { ParsedTicket } from './ticket.ts'
import type { Graph, GraphNode } from './types.ts'

export {
  authorPrompt,
  binderPrompt,
  BOUND_DIR,
  changedSources,
  followUpText,
  heldoutDir,
  parseSteps,
  parseVerdicts,
  stepName,
  stepsFile,
  type Step,
  type StepVerdict,
} from './heldout-text.ts'

const BINDER_TOOLS = ['Read', 'Grep', 'Glob', 'Write', 'Edit', 'Bash']

/**
 * One held-out agent session as a step of the pipeline log (#ms-store), with its cost
 * (#ms-cost) and its transcript named by the event (#ms-store-files). `build` is the held-out
 * session directory's name, the same for every session of the run.
 */
export async function sessionStep(
  cwd: string,
  o: { sessionDir: string; ticket: string; name: string; pipelinePath?: string },
  transcript: string,
  run: () => Promise<HeadlessResult>,
): Promise<HeadlessResult> {
  const ref = { build: basename(o.sessionDir), ticket: o.ticket, step: 'session' as const, name: o.name }
  const path = o.pipelinePath ?? paths.pipeline
  const since = Date.now()
  appendPipeline('step.started', ref, { path })
  const out = await run()
  const result = out.stopped ? 'stopped' : out.silent ? 'silent' : out.error ? 'error' : 'ok'
  appendPipeline(
    'step.ended',
    {
      ...ref,
      ms: Date.now() - since,
      result,
      ...(out.costUsd !== undefined ? { costUsd: out.costUsd } : {}),
      ...(out.tokens ? { tokens: out.tokens } : {}),
      ...(out.subagents !== undefined ? { responses: out.responses, subagents: out.subagents } : {}),
      ...(out.turns !== undefined ? { turns: out.turns } : {}),
      ...(out.error ? { error: out.error } : {}),
      file: relative(cwd, transcript),
    },
    { path },
  )
  return out
}

/** Every stored step of the run, in ticket order. */
export function readSteps(cwd: string, run: string): Step[] {
  const dir = heldoutDir(cwd, run)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => f.endsWith('.steps.md'))
    .sort()
    .flatMap((f) => {
      const num = f.replace(/\.steps\.md$/, '')
      return readFileSync(join(dir, f), 'utf8')
        .split(/\n\s*\n/)
        .map((t) => t.trim())
        .filter(Boolean)
        .map((text, i) => ({ id: `${num}.${i + 1}`, ticket: `${run}/${num}`, text }))
    })
}

/** Run the step author for one ticket and store its steps. No tools: it only answers. */
export async function authorSteps(
  cwd: string,
  o: {
    run: string
    ticketId: string
    brief: { ticket: ParsedTicket; stories: string[]; cards: GraphNode[] }
    timeoutMs: number
    silenceMs: number
    sessionDir: string
    signal?: AbortSignal
    pipelinePath?: string
  },
): Promise<{ file?: string; count: number; error?: string; costUsd: number }> {
  const dir = heldoutDir(cwd, o.run)
  mkdirSync(dir, { recursive: true })
  mkdirSync(o.sessionDir, { recursive: true })
  const transcript = join(o.sessionDir, `steps-${ticketNum(o.ticketId)}.jsonl`)
  const out = await sessionStep(cwd, { ...o, ticket: o.ticketId, name: `heldout-author-${ticketNum(o.ticketId)}` }, transcript, () =>
    runHeadless(dir, authorPrompt(o.brief), {
      timeoutMs: o.timeoutMs,
      silenceMs: o.silenceMs,
      signal: o.signal,
      tools: [],
      role: 'step-author',
      logPath: transcript,
    }),
  )
  const costUsd = out.costUsd ?? 0
  if (out.error) return { count: 0, error: out.error, costUsd }
  const steps = parseSteps(out.result ?? '')
  if (steps.length === 0) return { count: 0, error: 'the step author wrote no Given/When/Then scenario', costUsd }
  return { file: writeSteps(cwd, o.run, o.ticketId, steps, o.brief.cards), count: steps.length, costUsd }
}

/** The version of each card, by id, as a steps file records its sources (#st-heldout-step-fresh). */
export const sourcePrints = (cards: GraphNode[]) => Object.fromEntries(cards.map((n) => [n.id, textPrint(n)]))

/** Store the steps of one ticket and the versions of the cards they were written from. */
function writeSteps(cwd: string, run: string, ticketId: string, steps: string[], cards: GraphNode[]): string {
  const file = stepsFile(cwd, run, ticketId)
  writeFileSync(file, steps.length ? steps.join('\n\n') + '\n' : '')
  writeFileSync(sourcesFile(cwd, run, ticketId), JSON.stringify(sourcePrints(cards), null, 2) + '\n')
  return file
}

/** The source cards of one ticket's steps that changed since they were written. Empty when
 *  the ticket has no steps file (#st-heldout-step-fresh). */
export function staleSources(cwd: string, run: string, ticketId: string, cards: GraphNode[]): string[] {
  if (!existsSync(stepsFile(cwd, run, ticketId))) return []
  const path = sourcesFile(cwd, run, ticketId)
  const recorded = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>) : undefined
  return changedSources(recorded, sourcePrints(cards))
}

/** #st-heldout-step-fresh: the step author rewrites the steps of one ticket from its current
 *  cards, or drops them, after a card they came from changed. On an error the steps stay as
 *  they were, still stale. */
export async function rewriteSteps(
  cwd: string,
  o: {
    run: string
    ticketId: string
    brief: { ticket: ParsedTicket; stories: string[]; cards: GraphNode[] }
    changed: string[]
    timeoutMs: number
    silenceMs: number
    sessionDir: string
    signal?: AbortSignal
    pipelinePath?: string
  },
): Promise<{ count: number; error?: string; costUsd: number }> {
  const old = readFileSync(stepsFile(cwd, o.run, o.ticketId), 'utf8')
    .split(/\n\s*\n/)
    .map((t) => t.trim())
    .filter(Boolean)
  mkdirSync(o.sessionDir, { recursive: true })
  const transcript = join(o.sessionDir, `steps-${ticketNum(o.ticketId)}-rewrite-${Date.now()}.jsonl`)
  const out = await sessionStep(cwd, { ...o, ticket: o.ticketId, name: `heldout-author-${ticketNum(o.ticketId)}` }, transcript, () =>
    runHeadless(heldoutDir(cwd, o.run), rewritePrompt({ ...o.brief, steps: old, changed: o.changed }), {
      timeoutMs: o.timeoutMs,
      silenceMs: o.silenceMs,
      signal: o.signal,
      tools: [],
      role: 'step-author',
      logPath: transcript,
    }),
  )
  const costUsd = out.costUsd ?? 0
  if (out.error) return { count: old.length, error: out.error, costUsd }
  const steps = parseSteps(out.result ?? '')
  if (steps.length === 0 && !(out.result ?? '').includes(NO_STEPS))
    return { count: old.length, error: 'the step author wrote no Given/When/Then scenario', costUsd }
  writeSteps(cwd, o.run, o.ticketId, steps, o.brief.cards)
  return { count: steps.length, costUsd }
}

/** #val-heldout-repeat-red: the step author reads the steps of one ticket again, after some of
 *  them were red twice with the same output. A scenario it returns word for word is kept; one it
 *  rewrites or drops leaves the red set. On an error the steps stay as they were, all kept. */
export async function reviewSteps(
  cwd: string,
  o: {
    run: string
    ticketId: string
    brief: { ticket: ParsedTicket; stories: string[]; cards: GraphNode[] }
    red: RedStep[]
    timeoutMs: number
    silenceMs: number
    sessionDir: string
    signal?: AbortSignal
    pipelinePath?: string
  },
): Promise<{ kept: Set<string>; error?: string; costUsd: number }> {
  const old = readFileSync(stepsFile(cwd, o.run, o.ticketId), 'utf8')
    .split(/\n\s*\n/)
    .map((t) => t.trim())
    .filter(Boolean)
  const all = new Set(o.red.map((s) => s.id))
  mkdirSync(o.sessionDir, { recursive: true })
  const transcript = join(o.sessionDir, `steps-${ticketNum(o.ticketId)}-review-${Date.now()}.jsonl`)
  const out = await sessionStep(cwd, { ...o, ticket: o.ticketId, name: `heldout-author-${ticketNum(o.ticketId)}` }, transcript, () =>
    runHeadless(heldoutDir(cwd, o.run), reviewPrompt({ ...o.brief, steps: old, red: o.red }), {
      timeoutMs: o.timeoutMs,
      silenceMs: o.silenceMs,
      signal: o.signal,
      tools: [],
      role: 'step-author',
      logPath: transcript,
    }),
  )
  const costUsd = out.costUsd ?? 0
  if (out.error) return { kept: all, error: out.error, costUsd }
  const steps = parseSteps(out.result ?? '')
  if (steps.length === 0 && !(out.result ?? '').includes(NO_STEPS))
    return { kept: all, error: 'the step author wrote no Given/When/Then scenario', costUsd }
  writeSteps(cwd, o.run, o.ticketId, steps, o.brief.cards)
  return { kept: new Set(o.red.filter((s) => steps.includes(s.text)).map((s) => s.id)), costUsd }
}

export function readReds(cwd: string, run: string): Reds {
  const path = redsFile(cwd, run)
  return parseReds(existsSync(path) ? readFileSync(path, 'utf8') : undefined)
}

export function writeReds(cwd: string, run: string, reds: Reds): void {
  mkdirSync(heldoutDir(cwd, run), { recursive: true })
  writeFileSync(redsFile(cwd, run), JSON.stringify(reds, null, 2) + '\n')
}

/** #st-heldout-step-contradiction: the step author reads the red steps of one ticket against
 *  that ticket's cards. Returns the steps that contradict a decided card, by step id. On an
 *  error nothing contradicts: the build follow-up is the safe default. */
export async function checkSteps(
  cwd: string,
  o: {
    run: string
    ticketId: string
    brief: { ticket: ParsedTicket; stories: string[]; cards: GraphNode[] }
    red: RedStep[]
    timeoutMs: number
    silenceMs: number
    sessionDir: string
    signal?: AbortSignal
    pipelinePath?: string
  },
): Promise<{ contradicts: Map<string, { card: string; why: string }>; costUsd: number }> {
  mkdirSync(o.sessionDir, { recursive: true })
  const transcript = join(o.sessionDir, `steps-${ticketNum(o.ticketId)}-check-${Date.now()}.jsonl`)
  const out = await sessionStep(cwd, { ...o, ticket: o.ticketId, name: `heldout-author-${ticketNum(o.ticketId)}` }, transcript, () =>
    runHeadless(heldoutDir(cwd, o.run), contradictionPrompt({ ...o.brief, red: o.red }), {
      timeoutMs: o.timeoutMs,
      silenceMs: o.silenceMs,
      signal: o.signal,
      tools: [],
      role: 'step-author',
      logPath: transcript,
    }),
  )
  const costUsd = out.costUsd ?? 0
  if (out.error) return { contradicts: new Map(), costUsd }
  return {
    contradicts: parseContradictions(
      out.result ?? '',
      o.red.map((s) => s.id),
    ),
    costUsd,
  }
}

/** #st-followup-diagnose: a separate agent names the part that is wrong for each red step of a
 *  follow-up that used its cap. On an error nothing is named: the follow-up stays parked. */
export async function diagnoseSteps(
  cwd: string,
  o: {
    run: string
    ticketId: string
    brief: { ticket: ParsedTicket; stories: string[]; cards: GraphNode[] }
    red: RedStep[]
    stopped: string
    timeoutMs: number
    silenceMs: number
    sessionDir: string
    signal?: AbortSignal
    pipelinePath?: string
  },
): Promise<{ causes: Map<string, Diagnosis>; costUsd: number }> {
  mkdirSync(o.sessionDir, { recursive: true })
  const transcript = join(o.sessionDir, `steps-${ticketNum(o.ticketId)}-diagnose-${Date.now()}.jsonl`)
  const keptFile = join(keptDir(cwd, o.run), KEPT_FILE)
  const commands = Object.fromEntries(
    Object.entries(parseKept(existsSync(keptFile) ? readFileSync(keptFile, 'utf8') : undefined)).map(([id, k]) => [id, k.run]),
  )
  const out = await sessionStep(cwd, { ...o, ticket: o.ticketId, name: `heldout-author-${ticketNum(o.ticketId)}` }, transcript, () =>
    runHeadless(heldoutDir(cwd, o.run), diagnosisPrompt({ ...o.brief, red: o.red, stopped: o.stopped, commands }), {
      timeoutMs: o.timeoutMs,
      silenceMs: o.silenceMs,
      signal: o.signal,
      tools: [],
      role: 'step-author',
      logPath: transcript,
    }),
  )
  const costUsd = out.costUsd ?? 0
  if (out.error) return { causes: new Map(), costUsd }
  return {
    causes: parseDiagnosis(
      out.result ?? '',
      o.red.map((s) => s.id),
    ),
    costUsd,
  }
}

/** The setup script is wrong: forget it and every bound test, so the next held-out run writes
 *  one script and binds each step again (#val-heldout-binder-base). */
export function dropSetup(cwd: string, run: string): void {
  const dir = keptDir(cwd, run)
  rmSync(join(dir, SETUP_FILE), { force: true })
  if (existsSync(join(dir, KEPT_FILE))) writeFileSync(join(dir, KEPT_FILE), '{}')
}

/** Forget the bound tests of these steps, so the next held-out run binds them again. */
export function dropBound(cwd: string, run: string, ids: string[]): void {
  const path = join(keptDir(cwd, run), KEPT_FILE)
  if (!existsSync(path)) return
  const kept = parseKept(readFileSync(path, 'utf8'))
  for (const id of ids) delete kept[id]
  writeFileSync(path, JSON.stringify(kept, null, 2))
}

/** The steps that wait for a decision follow-up, by source ticket (#st-heldout-step-contradiction). */
export function readHolds(cwd: string, run: string): Map<string, Hold> {
  const dir = heldoutDir(cwd, run)
  const out = new Map<string, Hold>()
  if (!existsSync(dir)) return out
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.held.json')))
    out.set(`${run}/${f.replace(/\.held\.json$/, '')}`, JSON.parse(readFileSync(join(dir, f), 'utf8')) as Hold)
  return out
}

/** Hold the contradicting steps of one ticket back until `decision` merges. A second hold on the
 *  same ticket adds its steps and cards to the first. */
export function holdSteps(cwd: string, run: string, ticketId: string, hold: Hold): void {
  const old = readHolds(cwd, run).get(ticketId)
  const merged: Hold = old
    ? { decision: hold.decision, steps: [...new Set([...old.steps, ...hold.steps])], cards: [...new Set([...old.cards, ...hold.cards])] }
    : hold
  writeFileSync(holdFile(cwd, run, ticketId), JSON.stringify(merged, null, 2) + '\n')
}

/** The rewrite is done: the ticket's steps run again. */
export function releaseHold(cwd: string, run: string, ticketId: string): void {
  rmSync(holdFile(cwd, run, ticketId), { force: true })
}

/** `reused`: how many steps ran from a kept bound test, with no binder (#val-heldout-bind-new). */
export type HeldoutRun = { verdicts: StepVerdict[]; costUsd: number; reused: number; bound?: string; error?: string }

/** The binder's time per step it binds. A first guess; the binder's limit grows with the set
 *  so a large set does not time out where a small one would pass (#st-heldout-notrun). */
export const BINDER_MS_PER_STEP = 120_000

/** The binder's wall-clock limit: the configured session limit, or the per-step allowance
 *  times the steps, whichever is larger (#st-heldout-notrun). */
export function binderTimeoutMs(timeoutMs: number, steps: number): number {
  return Math.max(timeoutMs, steps * BINDER_MS_PER_STEP)
}

/** Run every step on the main line's tip (#st-plan-main), in a throwaway worktree: a step with a
 *  kept bound test runs it, and the binder binds the rest (#val-heldout-bind-new).
 *  `cwd` holds the map, the steps and the kept bound tests; `repo` is the target repository
 *  whose main line the binder runs on (#st-build-target), `cwd` when not given. */
export async function runHeldout(
  cwd: string,
  o: {
    run: string
    steps: Step[]
    timeoutMs: number
    silenceMs: number
    /** #lp-overseer-inflight: a test run the binder starts is a tool call in flight, not
     *  silence, while its process tree works. */
    inflight?: InflightWatch
    sessionDir: string
    label: string
    mainLine?: string
    /** The commit to run on, instead of the main line's tip at the start: the merge the run
     *  belongs to, while later merges move the main line beside it (#st-heldout-beside). */
    tip?: string
    signal?: AbortSignal
    repo?: string
    /** The merged ticket the run follows, for the binder's step in the pipeline log. */
    after?: string
    pipelinePath?: string
    /** The run's tickets that are not merged yet: the owners the binder may name for a
     *  capability the main line lacks (#st-heldout-unbuilt-capability). */
    unmerged?: Unmerged[]
    /** #val-heldout-rebind-red: a kept test that fails is not bound again. Set by a run that
     *  expects red, such as the probe of a test on the base commit. A rebind happens only in a
     *  ticket's build and in the final run. */
    noRebind?: boolean
  },
): Promise<HeldoutRun> {
  const repo = o.repo ?? cwd
  const unmerged = o.unmerged ?? []
  const tree = mkdtempSync(join(tmpdir(), 'werk-heldout-wt-'))
  /** The base projects this run built, removed with the worktree. */
  const bases: string[] = []
  const allError = (detail: string) => o.steps.map((s): StepVerdict => ({ id: s.id, result: 'binder-error', detail }))
  try {
    let tip: string
    try {
      tip = o.tip ?? (await mainLineTip(repo, o.mainLine ?? MAIN_LINE))
    } catch (e) {
      return { verdicts: allError(e instanceof Error ? e.message : String(e)), costUsd: 0, reused: 0 }
    }
    const add = await runGit(repo, ['worktree', 'add', '--detach', tree, tip])
    if (add.code !== 0) return { verdicts: allError(`git worktree add failed: ${add.stderr.trim()}`), costUsd: 0, reused: 0 }
    // #val-heldout-evidence: every step is on the record from the start, waiting.
    const evidence = startEvidence(cwd, o.run, o.label, o.steps)
    // #val-heldout-install, #build-tree-install: the tree's own install, never the checkout's.
    const missing = await installDependencies(tree, o.signal)
    if (missing) {
      evidence.finish(allError(missing))
      return { verdicts: allError(missing), costUsd: 0, reused: 0 }
    }
    // #val-heldout-bind-new: a step with a bound test for its current text is run without the
    // binder; only the steps with none are bound.
    const keptPath = keptDir(cwd, o.run)
    let kept = parseKept(existsSync(join(keptPath, KEPT_FILE)) ? readFileSync(join(keptPath, KEPT_FILE), 'utf8') : undefined)
    const { bound: haveTest, fresh } = splitBound(o.steps, kept)
    // The kept setup script goes with the kept tests, even when every step in this run needs the binder.
    if (existsSync(keptPath)) cpSync(keptPath, join(tree, BOUND_DIR), { recursive: true, filter: (p) => basename(p) !== KEPT_FILE })
    const runBound = async (): Promise<StepVerdict[]> => {
      const out: StepVerdict[] = []
      // #val-heldout-binder-base: the setup script builds one base project per run, before the
      // bound tests. A script that fails makes every bound test not run, never a pass.
      let base: string | undefined
      if (haveTest.length && existsSync(join(tree, BOUND_DIR, SETUP_FILE))) {
        base = mkdtempSync(join(tmpdir(), 'werk-heldout-base-'))
        bases.push(base)
        // #val-heldout-base-env: the base goes in the environment. A prefix assignment on the
        // command line reaches only its first simple command, so `cd x && bun test` lost it.
        const r = await runCheck(tree, `sh ${BOUND_DIR}/${SETUP_FILE}`, undefined, o.signal, { [BASE_VAR]: base })
        if (!r.ok)
          return haveTest.map(
            (s): StepVerdict => ({
              id: s.id,
              result: 'binder-error',
              detail: `the setup script did not build the base project: ${r.infra ?? r.tail}`,
            }),
          )
      }
      // One at a time: bound tests may share a port or a browser.
      for (const s of haveTest) {
        evidence.running(s.id)
        // The browser runner's report folder holds only this test's files.
        const results = join(tree, 'test-results')
        rmSync(results, { recursive: true, force: true })
        const shots = evidence.dirOf(s.id)
        mkdirSync(shots, { recursive: true })
        const since = Date.now()
        const r = await runCheck(tree, kept[s.id].run, undefined, o.signal, {
          ...(base ? { [BASE_VAR]: base } : {}),
          [SHOTS_ENV]: shots,
        })
        const v: StepVerdict = r.infra
          ? { id: s.id, result: 'binder-error', detail: `the bound test did not run: ${r.infra}` }
          : { id: s.id, result: r.ok ? 'pass' : 'fail', detail: r.ok ? 'the bound test passed' : r.tail }
        evidence.ended(s.id, v, Date.now() - since, r.output ?? r.tail, [results])
        out.push(v)
      }
      return out
    }
    const inOrder = (...parts: StepVerdict[][]) => {
      const byId = new Map(parts.flat().map((v) => [v.id, v]))
      return o.steps.map((s) => byId.get(s.id)!)
    }
    let costUsd = 0
    let bound: string | undefined
    /** One binder session over `steps`. What it wrote is kept for a person, and, when its report
     *  holds, the commands it recorded become the kept tests (`record` decides which). */
    const bind = async (
      steps: Step[],
      label: string,
      record: (verdicts: StepVerdict[], commands: Record<string, string>) => Kept,
    ): Promise<{ verdicts: StepVerdict[]; error?: string }> => {
      const failAll = (detail: string) => steps.map((s): StepVerdict => ({ id: s.id, result: 'binder-error', detail }))
      mkdirSync(o.sessionDir, { recursive: true })
      const transcript = join(o.sessionDir, `binder-${label}.jsonl`)
      // #val-heldout-base-env: the base path lives in the session's environment, so every shell
      // command of the binder has it. An export of its own lasts one command, and a copy from
      // the empty path that follows copies the whole root filesystem.
      const binderBase = mkdtempSync(join(tmpdir(), 'werk-heldout-base-'))
      bases.push(binderBase)
      // A report left by an earlier session in this tree is not this session's report.
      const reportPath = join(tree, BOUND_DIR, VERDICTS_FILE)
      rmSync(reportPath, { force: true })
      const out: HeadlessResult = await sessionStep(
        cwd,
        { ...o, ticket: o.after ?? `${o.run}/${o.label}`, name: `heldout-binder-${label}` },
        transcript,
        () =>
          runHeadless(tree, binderPrompt(steps, unmerged), {
            timeoutMs: binderTimeoutMs(o.timeoutMs, steps.length),
            silenceMs: o.silenceMs,
            signal: o.signal,
            inflight: o.inflight,
            tools: BINDER_TOOLS,
            // Without this the binder can start subagents, end its turn while they still run,
            // and leave no report: every step of the session then counts as a binder error.
            onlyTools: true,
            role: 'binder',
            logPath: transcript,
            env: { [BASE_VAR]: binderBase },
            ownTree: true,
          }),
      )
      costUsd += out.costUsd ?? 0
      // Keep what the binder wrote, for a person; it never goes into the main line.
      if (existsSync(join(tree, BOUND_DIR))) {
        bound = join(heldoutDir(cwd, o.run), 'bound', label)
        cpSync(join(tree, BOUND_DIR), bound, { recursive: true })
      }
      if (out.error) return { verdicts: failAll(`the binder session failed: ${out.error}`), error: out.error }
      // #lp-heldout-binder rule 2: a binder that touched the product has fitted it to the test.
      // -z: raw paths. Without it git quotes a path with unusual characters, and the quote hides
      // the test directory prefix.
      const status = (await runGit(tree, ['status', '--porcelain', '-z', '--untracked-files=all'])).stdout
      const touched = changedPaths(status).filter(
        (f) => !f.startsWith(`${BOUND_DIR}/`) && f !== 'node_modules' && !f.startsWith('node_modules/'),
      )
      if (touched.length) return { verdicts: failAll(`the binder changed files outside ${BOUND_DIR}/: ${touched.join(', ')}`) }
      // #val-heldout-binder-report-file: the report file, not the last reply. The last reply is
      // read only when the binder wrote no file.
      const report = existsSync(reportPath) ? readFileSync(reportPath, 'utf8') : (out.result ?? '')
      const verdicts = parseVerdicts(
        report,
        steps,
        unmerged.map((t) => t.id),
      )
      if (typeof verdicts === 'string') return { verdicts: failAll(verdicts) }
      // Bind once: what the binder wrote stays, with the command that runs it, for the next merge.
      const commandsPath = join(tree, BOUND_DIR, COMMANDS_FILE)
      kept = record(verdicts, parseCommands(existsSync(commandsPath) ? readFileSync(commandsPath, 'utf8') : undefined))
      mkdirSync(keptPath, { recursive: true })
      const notKept = new Set([COMMANDS_FILE, VERDICTS_FILE])
      if (existsSync(join(tree, BOUND_DIR)))
        cpSync(join(tree, BOUND_DIR), keptPath, { recursive: true, filter: (p) => !notKept.has(basename(p)) })
      writeFileSync(join(keptPath, KEPT_FILE), JSON.stringify(kept, null, 2))
      return { verdicts }
    }

    /** #val-heldout-rebind-red: a kept test that fails gets its step bound once more, from the
     *  step text alone, before the step counts red. Once per step per run. */
    const rebindReds = async (keptVerdicts: StepVerdict[]): Promise<StepVerdict[]> => {
      const reboundPath = join(heldoutDir(cwd, o.run), REBOUND_FILE)
      const rebound = new Set(parseRebound(existsSync(reboundPath) ? readFileSync(reboundPath, 'utf8') : undefined))
      const reds = keptVerdicts.filter((v) => v.result === 'fail' && !rebound.has(v.id))
      if (!reds.length || o.signal?.aborted) return keptVerdicts
      const steps = o.steps.filter((s) => reds.some((v) => v.id === s.id))
      // Recorded before the session, so a session that dies still used the step's one rebind.
      for (const s of steps) rebound.add(s.id)
      writeFileSync(reboundPath, JSON.stringify([...rebound]))
      for (const s of steps) evidence.running(s.id)
      // The binder does not see the old tests: their files leave the tree, unless another kept
      // test still runs them. Its old commands go too.
      const others = Object.entries(kept)
        .filter(([id]) => !steps.some((s) => s.id === id))
        .map(([, k]) => k.run)
      // Only a pass replaces a kept test, so the old test files in the kept store are put back
      // for every step that keeps its old command: the binder may have written a failed test
      // over the same path.
      const old = new Map<string, { run: string; files: Map<string, Buffer> }>()
      for (const s of steps) {
        const files = new Map<string, Buffer>()
        for (const file of testFiles(kept[s.id].run)) {
          const p = join(keptPath, file.slice(BOUND_DIR.length + 1))
          if (existsSync(p)) files.set(p, readFileSync(p))
        }
        old.set(s.id, { run: kept[s.id].run, files })
      }
      for (const s of steps) {
        for (const file of testFiles(kept[s.id].run)) if (!others.some((r) => r.includes(file))) rmSync(join(tree, file), { force: true })
      }
      rmSync(join(tree, BOUND_DIR, COMMANDS_FILE), { force: true })
      const second = await bind(steps, `${o.label}-rebind`, (verdicts, commands) => keptAfterRebind(kept, steps, verdicts, commands))
      for (const s of steps) {
        const before = old.get(s.id)!
        if (kept[s.id]?.run !== before.run) continue
        for (const [p, content] of before.files) writeFileSync(p, content)
      }
      return keptVerdicts.map((v) => {
        const n = second.verdicts.find((x) => x.id === v.id)
        if (!n) return v
        if (n.result === 'pass')
          return { id: v.id, result: 'pass', detail: `the kept test failed, and a new binding of the step passed: ${n.detail}` }
        if (n.result === 'fail')
          return {
            id: v.id,
            result: 'fail',
            detail: `The kept test failed:\n${v.detail}\n\nA new binding of the step failed too:\n${n.detail}`,
          }
        return n
      })
    }

    let binderVerdicts: StepVerdict[] = []
    let error: string | undefined
    for (const s of fresh) evidence.running(s.id)
    if (fresh.length)
      ({ verdicts: binderVerdicts, error } = await bind(fresh, o.label, (verdicts, commands) => keptAfter(kept, fresh, verdicts, commands)))
    // The bound tests run after the binder, in the worktree the finally below removes.
    const ranBound = await runBound()
    const keptVerdicts = o.noRebind ? ranBound : await rebindReds(ranBound)
    const verdicts = inOrder(keptVerdicts, binderVerdicts)
    evidence.finish(verdicts)
    return { verdicts, costUsd, reused: haveTest.length, bound, ...(error ? { error } : {}) }
  } finally {
    for (const b of bases) rmSync(b, { recursive: true, force: true })
    const removed = await runGit(repo, ['worktree', 'remove', '--force', tree])
    if (removed.code !== 0) {
      rmSync(tree, { recursive: true, force: true })
      await runGit(repo, ['worktree', 'prune'])
    }
  }
}

/** Put more red steps into the follow-up of the same source ticket that has not started to
 *  build: its file is written again with every step, and the board revises its title and steps.
 *  Returns its id (#st-followup-one-open). */
export function extendFollowUp(
  cwd: string,
  o: { open: Ticket; of: Ticket; steps: Step[]; cites: string[]; checks: string[]; touches?: string[]; boardPath: string },
): string {
  writeFileSync(join(cwd, o.open.file), followUpText(o))
  appendBoard(
    'ticket.revised',
    {
      id: o.open.id,
      title: `Follow-up for ${o.of.id}: ${o.steps.map((s) => s.id).join(', ')}`,
      blockedBy: o.open.blockedBy,
      steps: o.steps.map((s) => s.id),
    },
    { path: o.boardPath },
  )
  return o.open.id
}

/** Write a follow-up ticket file and place it alone, in ready (#build-followup-file). Returns its
 *  id, or undefined when it failed its own checks and is not filed. */
export function fileFollowUp(
  g: Graph,
  cwd: string,
  o: { run: string; of: Ticket; steps: Step[]; cites: string[]; checks: string[]; touches?: string[]; boardPath: string },
): string | undefined {
  const title = `Follow-up for ${o.of.id}: ${o.steps.map((s) => s.id).join(', ')}`
  return fileStepFollowUp(g, cwd, {
    run: o.run,
    of: o.of.id,
    text: followUpText(o),
    title,
    steps: o.steps.map((s) => s.id),
    boardPath: o.boardPath,
  })
}

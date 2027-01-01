/**
 * The held-out set. See #val-heldout, #val-stage.
 *
 * Three parts, each its own agent, none of them the builder:
 *
 *   - The step author (#val-heldout-steps) writes Given/When/Then steps (#val-heldout-steps)
 *     from the ticket's brief, while the builder builds. It gets no tools: it cannot read the
 *     code, and the steps it answers with are stored by this file in .werk/heldout/<run>/,
 *     outside every worktree a builder works in.
 *   - The binder (#val-heldout-binder) turns a step of the run's merged tickets
 *     (#st-heldout-merged-only) into a test on the merged tree, once (#val-heldout-bind-new):
 *     it binds only the steps with no bound test for their current text. The kept bound tests of
 *     the other steps run with no agent. Each step reports pass, fail (a missing feature), or binder-error.
 *     It works in a throwaway worktree; its tests never reach the main line. A binder that
 *     changes a file outside its test directory has fitted the code to the test, so its whole
 *     report is void.
 *   - A failed step files a follow-up ticket whose text holds that step, word for word, and
 *     no other step and no test code (#val-heldout-feedback).
 *
 * Each steps file records the version of each card it was written from. Before a run, the
 * step author rewrites or drops the steps of a ticket whose source card changed since
 * (#val-heldout-fresh).
 */
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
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
  reboundFile,
  testFiles,
  type Kept,
  writerClashes,
  writerGroups,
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
  judgedRewritePrompt,
  NO_STEPS,
  parseContradictions,
  parseSteps,
  parseVerdicts,
  rewritePrompt,
  SETUP_FILE,
  sourcesFile,
  splitSteps,
  stepPrint,
  stepsFile,
  ticketNum,
} from './heldout-text.ts'
import { parseJudgedStore, type Judged, type JudgedStore } from './step-judge-text.ts'
import { MAX_TICKET_CHARS } from './ticket.ts'
import { textPrint } from './ticket-watch.ts'
import type { Diagnosis, Hold, RedStep, Reds, Step, StepVerdict, Unmerged } from './heldout-text.ts'
import { MAIN_LINE, mainLineTip } from './merge.ts'
import { installDependencies } from './loop.ts'
import { startEvidence } from './heldout-evidence.ts'
import { runWatched } from './heldout-scratch.ts'
import { SHOTS_ENV } from './visual.ts'
import { runGit, runHeadless } from './prototype.ts'
import type { HeadlessResult, InflightWatch } from './prototype.ts'
import { reap } from './reap.ts'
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
 * (#ms-cost) and its transcript named by the event (#ms-store-detail). `build` is the held-out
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
  // The start names the transcript too: a running session has a log, and the name says what a
  // step author does.
  appendPipeline('step.started', { ...ref, file: relative(cwd, transcript) }, { path })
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

/** #val-heldout-own-leaves: what the judge said about each step, one file per run. */
const judgedFile = (cwd: string, run: string) => join(heldoutDir(cwd, run), 'judged.json')

export function readJudged(cwd: string, run: string): JudgedStore {
  const path = judgedFile(cwd, run)
  return parseJudgedStore(existsSync(path) ? readFileSync(path, 'utf8') : undefined)
}

/** Remember the judge's answer for this text of the step. */
export function recordJudged(cwd: string, run: string, step: Step, judged: Judged): void {
  mkdirSync(heldoutDir(cwd, run), { recursive: true })
  const next = { ...readJudged(cwd, run), [stepPrint(step)]: judged }
  writeFileSync(judgedFile(cwd, run), JSON.stringify(next, null, 2) + '\n')
}

/** The blocks of a ticket's steps file, one per step, in the order that gives each its id. */
const stepBlocks = (file: string) =>
  readFileSync(file, 'utf8')
    .split(/\n\s*\n/)
    .map((t) => t.trim())
    .filter(Boolean)

/** Every stored step of the run, in ticket order. A step that the judge dropped is left out, and
 *  stays in its file, so the ids of the steps after it do not change. */
export function readSteps(cwd: string, run: string): Step[] {
  const dir = heldoutDir(cwd, run)
  if (!existsSync(dir)) return []
  const judged = readJudged(cwd, run)
  return readdirSync(dir)
    .filter((f) => f.endsWith('.steps.md'))
    .sort()
    .flatMap((f) => {
      const num = f.replace(/\.steps\.md$/, '')
      return stepBlocks(join(dir, f))
        .map((text, i) => ({ id: `${num}.${i + 1}`, ticket: `${run}/${num}`, text }))
        .filter((s) => judged[stepPrint(s)]?.action !== 'dropped')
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

/** The version of each card, by id, as a steps file records its sources (#val-heldout-fresh). */
export const sourcePrints = (cards: GraphNode[]) => Object.fromEntries(cards.map((n) => [n.id, textPrint(n)]))

/** Store the steps of one ticket and the versions of the cards they were written from. */
function writeSteps(cwd: string, run: string, ticketId: string, steps: string[], cards: GraphNode[]): string {
  const file = stepsFile(cwd, run, ticketId)
  writeFileSync(file, steps.length ? steps.join('\n\n') + '\n' : '')
  writeFileSync(sourcesFile(cwd, run, ticketId), JSON.stringify(sourcePrints(cards), null, 2) + '\n')
  return file
}

/** The source cards of one ticket's steps that changed since they were written. Empty when
 *  the ticket has no steps file (#val-heldout-fresh). */
export function staleSources(cwd: string, run: string, ticketId: string, cards: GraphNode[]): string[] {
  if (!existsSync(stepsFile(cwd, run, ticketId))) return []
  const path = sourcesFile(cwd, run, ticketId)
  const recorded = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>) : undefined
  return changedSources(recorded, sourcePrints(cards))
}

/** #val-heldout-fresh: the step author rewrites the steps of one ticket from its current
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

/** #val-heldout-own-leaves: the step author rewrites one step that the judge found wrong, or
 *  drops it. The other steps of the ticket keep their text and their ids. `step`: the new one.
 *  With neither `step` nor `error`, the author dropped it; on an error the step stays. */
export async function rewriteStep(
  cwd: string,
  o: {
    run: string
    step: Step
    brief: { ticket: ParsedTicket; stories: string[]; cards: GraphNode[] }
    card?: string
    quote?: string
    /** The judge's own pick, where no card settles the step. */
    rule?: string
    why: string
    timeoutMs: number
    silenceMs: number
    sessionDir: string
    signal?: AbortSignal
    pipelinePath?: string
  },
): Promise<{ step?: Step; error?: string; costUsd: number }> {
  const num = ticketNum(o.step.ticket)
  mkdirSync(o.sessionDir, { recursive: true })
  const transcript = join(o.sessionDir, `steps-${o.step.id}-judged-${Date.now()}.jsonl`)
  const out = await sessionStep(cwd, { ...o, ticket: o.step.ticket, name: `heldout-author-${num}` }, transcript, () =>
    runHeadless(heldoutDir(cwd, o.run), judgedRewritePrompt({ ...o.brief, ...o, step: o.step.text }), {
      timeoutMs: o.timeoutMs,
      silenceMs: o.silenceMs,
      signal: o.signal,
      tools: [],
      role: 'step-author',
      logPath: transcript,
    }),
  )
  const costUsd = out.costUsd ?? 0
  if (out.error) return { error: out.error, costUsd }
  const [text] = parseSteps(out.result ?? '')
  if (!text) {
    return (out.result ?? '').includes(NO_STEPS) ? { costUsd } : { error: 'the step author wrote no Given/When/Then scenario', costUsd }
  }
  if (text === o.step.text) return { error: 'the step author kept the step as it was', costUsd }
  // Read again: the file may have changed while the session ran.
  const file = stepsFile(cwd, o.run, o.step.ticket)
  const blocks = stepBlocks(file)
  const at = Number(o.step.id.split('.')[1]) - 1
  if (blocks[at] !== o.step.text) return { error: 'the steps changed while the step author ran', costUsd }
  blocks[at] = text
  writeFileSync(file, blocks.join('\n\n') + '\n')
  return { step: { ...o.step, text }, costUsd }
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

/** The binder's time per step it binds: its limit grows with the set, so a large set does not
 *  time out where a small one would pass (#val-heldout-notrun-time-limit). */
export const BINDER_MS_PER_STEP = 300_000

/** The binder's wall-clock limit: the configured session limit, ten minutes by default, plus the
 *  per-step allowance for each step it binds (#val-heldout-notrun-time-limit). The larger of the
 *  two stopped working binders of 5 to 8 steps after 10 to 16 minutes. */
export function binderTimeoutMs(timeoutMs: number, steps: number): number {
  return timeoutMs + steps * BINDER_MS_PER_STEP
}

/** #val-heldout-base-env: why a kept test or the setup script may not start with this base, or
 *  undefined when it may. `reads`: the kept tests read the base. An empty base turns
 *  `cp -R "$WERK_BASE/." "$d"` into a copy of the whole root filesystem, so nothing starts with a
 *  base path that is empty or names no folder, and a test that reads the base never starts with none. */
export function baseRefusal(base: string | undefined, reads: boolean): string | undefined {
  if (base === undefined)
    return reads ? `the kept tests read $${BASE_VAR}, but no setup script builds the base project, so the step was not run` : undefined
  if (!base.trim() || resolve(base) === resolve('/')) return `the base project path is empty, so the step was not run`
  if (!existsSync(base) || !statSync(base).isDirectory()) return `the base project folder ${base} does not exist, so the step was not run`
  return undefined
}

/** Whether a file of the kept tests in `dir` names the base variable. A helper that a test
 *  sources reads the base too, so every file counts, not only the ones a command names. */
export function boundReadsBase(dir: string): boolean {
  if (!existsSync(dir)) return false
  for (const e of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isFile()) continue
    const p = join(e.parentPath, e.name)
    if (/(^|\/)(node_modules|test-results)(\/|$)/.test(relative(dir, p))) continue
    if (statSync(p).size > 1024 * 1024) continue
    if (readFileSync(p, 'utf8').includes(BASE_VAR)) return true
  }
  return false
}

/** A print of the content of every file under `dir`, by its path from `dir`. The report and the
 *  command list of a session are its own, never a test, so they are left out. */
function filePrints(dir: string): Map<string, string> {
  const out = new Map<string, string>()
  if (!existsSync(dir)) return out
  for (const e of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isFile()) continue
    const rel = relative(dir, join(e.parentPath, e.name))
    if (rel === COMMANDS_FILE || rel === VERDICTS_FILE) continue
    out.set(
      rel,
      createHash('sha1')
        .update(readFileSync(join(dir, rel)))
        .digest('hex'),
    )
  }
  return out
}

/** Run `f` on each item, at most `atOnce` at a time; the next starts when one ends. With
 *  `firstAlone`, the first item runs on its own before the rest start. */
export async function inPool<T, R>(items: T[], atOnce: number, firstAlone: boolean, f: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  if (firstAlone && items.length) out[next] = await f(items[next++], 0)
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await f(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.max(0, Math.min(atOnce, items.length - next)) }, worker))
  return out
}

/** Run every step on the main line's tip (#build-merge), in a throwaway worktree: a step with a
 *  kept bound test runs it, and the binder binds the rest (#val-heldout-bind-new).
 *  `cwd` holds the map, the steps and the kept bound tests; `repo` is the target repository
 *  whose main line the binder runs on (#build-target), `cwd` when not given. */
export async function runHeldout(
  cwd: string,
  o: {
    run: string
    steps: Step[]
    timeoutMs: number
    silenceMs: number
    /** #build-overseer-inflight: a test run the binder starts is a tool call in flight, not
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
     *  capability the main line lacks (#val-heldout-unbuilt). */
    unmerged?: Unmerged[]
    /** #val-heldout-rebind-red: a kept test that fails is not bound again. Set by a run that
     *  expects red, such as the probe of a test on the base commit. A rebind happens only in a
     *  ticket's build and in the final run. */
    noRebind?: boolean
    /** #val-heldout-judge-wrong-test: the judge's reason, by step id, for each step whose test
     *  is written again. The test writer gets the reason, and the new test then runs once: that
     *  run is the step's verdict. The caller drops the old bound test first. */
    repair?: Record<string, string>
    /** #val-heldout-own-rerun: a red test runs once more on the same candidate, and green on the
     *  second run passes the step as flaky. Set only by a ticket's own gate on its candidate. */
    rerunRed?: boolean
    /** The limit on what each kept test or setup script writes into its own temp folder, and how
     *  often the run measures it; the module's constants when not given. */
    tmpLimit?: { limitBytes?: number; pollMs?: number }
    /** #val-heldout-final-writers: the steps that need a test are split into groups of
     *  `perGroup` tickets, and one test writer session per group runs, `atOnce` at a time. Set
     *  only by the final run; without it one session writes every test. */
    writers?: { perGroup: number; atOnce: number }
  },
): Promise<HeldoutRun> {
  const repo = o.repo ?? cwd
  const unmerged = o.unmerged ?? []
  const tree = mkdtempSync(join(tmpdir(), 'werk-heldout-wt-'))
  /** The base projects this run built, removed with the worktree. */
  const bases: string[] = []
  /** The worktrees of the run's test writer groups, removed with the main one. */
  const trees: string[] = []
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
    /** #val-heldout-binder-base: the setup script builds one base project before the kept tests
     *  of `list` run. A script that fails makes every one of them not run, never a pass. */
    const prepare = async (list: Step[]): Promise<{ base?: string; reads: boolean } | { refused: string }> => {
      let base: string | undefined
      if (list.length && existsSync(join(tree, BOUND_DIR, SETUP_FILE))) {
        base = mkdtempSync(join(tmpdir(), 'werk-heldout-base-'))
        bases.push(base)
        const refused = baseRefusal(base, true)
        if (refused) return { refused }
        // #val-heldout-base-env: the base goes in the environment. A prefix assignment on the
        // command line reaches only its first simple command, so `cd x && bun test` lost it.
        const r = await runWatched(tree, `sh ${BOUND_DIR}/${SETUP_FILE}`, { signal: o.signal, env: { [BASE_VAR]: base }, ...o.tmpLimit })
        if (r.overLimit) return { refused: `the setup script did not build the base project: ${r.overLimit}` }
        if (!r.ok) return { refused: `the setup script did not build the base project: ${r.infra ?? r.tail}` }
      }
      // With no setup script, a test that reads the base would read an empty path.
      const reads = base === undefined && list.length > 0 && boundReadsBase(join(tree, BOUND_DIR))
      return { base, reads }
    }
    type KeptRun = { v: StepVerdict; output: string; results: string }
    /** A test writer group's own worktree: what its test folder held when its session started,
     *  and the files that the run's groups wrote into the kept store so far, shared by all. */
    type WriterTree = { tree: string; start: Map<string, string>; written: Map<string, string> }
    /** One run of a step's kept test: its verdict, its whole output, and its report folder. */
    const runKept = async (s: Step, env: { base?: string; reads: boolean }): Promise<KeptRun> => {
      // The browser runner's report folder holds only this test's files.
      const results = join(tree, 'test-results')
      rmSync(results, { recursive: true, force: true })
      const shots = evidence.dirOf(s.id)
      mkdirSync(shots, { recursive: true })
      // Checked before each test: a test before it may have removed the base.
      const refused = baseRefusal(env.base, env.reads)
      if (refused) return { v: { id: s.id, result: 'binder-error', detail: refused }, output: refused, results }
      const r = await runWatched(tree, kept[s.id].run, {
        signal: o.signal,
        env: { ...(env.base ? { [BASE_VAR]: env.base } : {}), [SHOTS_ENV]: shots },
        ...o.tmpLimit,
      })
      const v: StepVerdict = r.overLimit
        ? { id: s.id, result: 'binder-error', detail: `the bound test did not run to its end: ${r.overLimit}` }
        : r.infra
          ? { id: s.id, result: 'binder-error', detail: `the bound test did not run: ${r.infra}` }
          : { id: s.id, result: r.ok ? 'pass' : 'fail', detail: r.ok ? 'the bound test passed' : r.tail }
      return { v, output: r.output ?? r.tail, results }
    }
    /** #val-heldout-own-rerun: a red test runs once more on the same candidate. Green on the
     *  second run is the step's verdict, with the cause flaky. Red again keeps the first verdict. */
    const again = async (s: Step, first: KeptRun, env: { base?: string; reads: boolean }): Promise<KeptRun> => {
      const second = await runKept(s, env)
      const output = `${first.output}\n\n--- the second run on the same candidate ---\n\n${second.output}`
      if (second.v.result !== 'pass') return { ...first, output, results: second.results }
      const detail = `the bound test failed, then passed when it ran once more on the same candidate. The first run saw:\n${first.v.detail}`
      return { v: { id: s.id, result: 'pass', flaky: true, detail }, output, results: second.results }
    }
    const rerun = (v: StepVerdict) => !!o.rerunRed && v.result === 'fail' && !o.signal?.aborted
    const runBound = async (): Promise<StepVerdict[]> => {
      const out: StepVerdict[] = []
      const env = await prepare(haveTest)
      if ('refused' in env) return haveTest.map((s): StepVerdict => ({ id: s.id, result: 'binder-error', detail: env.refused }))
      // One at a time: bound tests may share a port or a browser.
      for (const s of haveTest) {
        evidence.running(s.id)
        const since = Date.now()
        let run = await runKept(s, env)
        if (rerun(run.v)) run = await again(s, run, env)
        evidence.ended(s.id, run.v, Date.now() - since, run.output, [run.results])
        out.push(run.v)
      }
      return out
    }
    /** #val-heldout-own-rerun: a step the binder just bound red runs its new kept test once more. */
    const rerunFresh = async (verdicts: StepVerdict[]): Promise<StepVerdict[]> => {
      const reds = fresh.filter((s) => kept[s.id] && !o.repair?.[s.id] && verdicts.some((v) => v.id === s.id && rerun(v)))
      if (!reds.length) return verdicts
      const env = await prepare(reds)
      if ('refused' in env) return verdicts
      const next = new Map<string, StepVerdict>()
      for (const s of reds) {
        evidence.running(s.id)
        const since = Date.now()
        const first = verdicts.find((v) => v.id === s.id)!
        const run = await again(s, { v: first, output: first.detail, results: '' }, env)
        evidence.ended(s.id, run.v, Date.now() - since, run.output, [run.results])
        next.set(s.id, run.v)
      }
      return verdicts.map((v) => next.get(v.id) ?? v)
    }
    /** #val-heldout-judge-wrong-test: each test that was written again runs once here, and that
     *  run is the step's verdict, not the writer's report. With no kept test nothing ran, so the
     *  step is not run. */
    const runRepaired = async (verdicts: StepVerdict[]): Promise<StepVerdict[]> => {
      const list = fresh.filter((s) => o.repair?.[s.id])
      if (!list.length || o.signal?.aborted) return verdicts
      const next = new Map<string, StepVerdict>()
      for (const v of verdicts) {
        if (!o.repair?.[v.id] || kept[v.id] || (v.result !== 'pass' && v.result !== 'fail')) continue
        next.set(v.id, { id: v.id, result: 'binder-error', detail: `the test writer kept no test, so nothing ran. It said: ${v.detail}` })
      }
      const written = list.filter((s) => kept[s.id]?.print === stepPrint(s))
      const env = await prepare(written)
      for (const s of written) {
        if ('refused' in env) {
          next.set(s.id, { id: s.id, result: 'binder-error', detail: env.refused })
          continue
        }
        evidence.running(s.id)
        const since = Date.now()
        const run = await runKept(s, env)
        evidence.ended(s.id, run.v, Date.now() - since, run.output, [run.results])
        next.set(s.id, run.v)
      }
      return verdicts.map((v) => next.get(v.id) ?? v)
    }
    const inOrder = (...parts: StepVerdict[][]) => {
      const byId = new Map(parts.flat().map((v) => [v.id, v]))
      return o.steps.map((s) => byId.get(s.id)!)
    }
    let costUsd = 0
    let bound: string | undefined
    /** One binder session over `steps`. What it wrote is kept for a person, and, when its report
     *  holds, the commands it recorded become the kept tests (`record` decides which). */
    const session = async (
      steps: Step[],
      label: string,
      record: (verdicts: StepVerdict[], commands: Record<string, string>) => Kept,
      group?: WriterTree,
    ): Promise<{ verdicts: StepVerdict[]; error?: string }> => {
      /** A group's session works in a worktree of its own; any other in the run's own. */
      const wt = group?.tree ?? tree
      const failAll = (detail: string) => steps.map((s): StepVerdict => ({ id: s.id, result: 'binder-error', detail }))
      mkdirSync(o.sessionDir, { recursive: true })
      const transcript = join(o.sessionDir, `binder-${label}.jsonl`)
      // #val-heldout-base-env: the base path lives in the session's environment, so every shell
      // command of the binder has it. An export of its own lasts one command, and a copy from
      // the empty path that follows copies the whole root filesystem.
      const binderBase = mkdtempSync(join(tmpdir(), 'werk-heldout-base-'))
      bases.push(binderBase)
      // A report left by an earlier session in this tree is not this session's report.
      const reportPath = join(wt, BOUND_DIR, VERDICTS_FILE)
      rmSync(reportPath, { force: true })
      const out: HeadlessResult = await sessionStep(
        cwd,
        { ...o, ticket: o.after ?? `${o.run}/${o.label}`, name: `heldout-binder-${label}` },
        transcript,
        () =>
          runHeadless(wt, binderPrompt(steps, unmerged, o.repair), {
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
      if (existsSync(join(wt, BOUND_DIR))) {
        bound = join(heldoutDir(cwd, o.run), 'bound', label)
        cpSync(join(wt, BOUND_DIR), bound, { recursive: true })
      }
      if (out.error) return { verdicts: failAll(`the binder session failed: ${out.error}`), error: out.error }
      // #val-heldout-binder rule 2: a binder that touched the product has fitted it to the test.
      // -z: raw paths. Without it git quotes a path with unusual characters, and the quote hides
      // the test directory prefix.
      const status = (await runGit(wt, ['status', '--porcelain', '-z', '--untracked-files=all'])).stdout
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
      const commandsPath = join(wt, BOUND_DIR, COMMANDS_FILE)
      const commands = parseCommands(existsSync(commandsPath) ? readFileSync(commandsPath, 'utf8') : undefined)
      mkdirSync(keptPath, { recursive: true })
      if (group) {
        // #val-heldout-final-writers: only the files this group wrote go into the kept store, so
        // a group never puts back an older copy of a file that another group changed. A file
        // that an earlier group wrote with other content, such as a second setup script, cannot
        // hold both: this group's tests are not kept, and the next final run writes them again.
        // Its verdicts still stand: its tests ran in its own tree.
        const before = filePrints(keptPath)
        const now = filePrints(join(wt, BOUND_DIR))
        const wrote = new Map([...now].filter(([p, print]) => group.start.get(p) !== print))
        const clash = writerClashes(group.written, wrote)
        if (clash.length) {
          console.error(`  held-out ${label}: its tests are not kept, another test writer of this run wrote ${clash.join(', ')}`)
          return { verdicts }
        }
        kept = record(verdicts, commands)
        for (const [p, print] of wrote) {
          if (before.get(p) !== print) {
            mkdirSync(dirname(join(keptPath, p)), { recursive: true })
            copyFileSync(join(wt, BOUND_DIR, p), join(keptPath, p))
          }
          group.written.set(p, print)
        }
      } else {
        kept = record(verdicts, commands)
        const notKept = new Set([COMMANDS_FILE, VERDICTS_FILE])
        if (existsSync(join(wt, BOUND_DIR)))
          cpSync(join(wt, BOUND_DIR), keptPath, { recursive: true, filter: (p) => !notKept.has(basename(p)) })
      }
      writeFileSync(join(keptPath, KEPT_FILE), JSON.stringify(kept, null, 2))
      return { verdicts }
    }

    /** #val-heldout-evidence: a session's steps get their result when it ends, not when the whole
     *  pass ends. Until then they wait: only a test that executes is running. */
    const bind = async (...args: Parameters<typeof session>) => {
      const out = await session(...args)
      for (const v of out.verdicts) evidence.answered(v)
      return out
    }

    /** #val-heldout-rebind-red: a kept test that fails gets its step bound once more, from the
     *  step text alone, before the step counts red. Once per step per run; each final run is a
     *  run of its own (#val-heldout-rebind-per-final). */
    const rebindReds = async (keptVerdicts: StepVerdict[]): Promise<StepVerdict[]> => {
      const reboundPath = join(heldoutDir(cwd, o.run), reboundFile(o.label))
      const rebound = new Set(parseRebound(existsSync(reboundPath) ? readFileSync(reboundPath, 'utf8') : undefined))
      const reds = keptVerdicts.filter((v) => v.result === 'fail' && !rebound.has(v.id))
      if (!reds.length || o.signal?.aborted) return keptVerdicts
      const steps = o.steps.filter((s) => reds.some((v) => v.id === s.id))
      // Recorded before the session, so a session that dies still used the step's one rebind.
      for (const s of steps) rebound.add(s.id)
      writeFileSync(reboundPath, JSON.stringify([...rebound]))
      for (const s of steps) evidence.waits(s.id)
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

    /** #val-heldout-final-writers: one test writer session per group of tickets, each in its own
     *  worktree with its own test folder, report, base and copy for a person. A group whose
     *  session fails leaves its steps not run, and the other groups go on. */
    const bindInGroups = async (groups: Step[][], w: { atOnce: number }): Promise<{ verdicts: StepVerdict[]; error?: string }> => {
      const written = new Map<string, string>()
      // Worktrees of one repository are added one at a time: git locks its own records.
      let adding: Promise<unknown> = Promise.resolve()
      const writerTree = async (): Promise<WriterTree | { error: string }> => {
        const t = mkdtempSync(join(tmpdir(), 'werk-heldout-wt-'))
        trees.push(t)
        const add = adding.then(() => runGit(repo, ['worktree', 'add', '--detach', t, tip]))
        adding = add.catch(() => undefined)
        const r = await add
        if (r.code !== 0) return { error: `git worktree add failed: ${r.stderr.trim()}` }
        const missing = await installDependencies(t, o.signal)
        if (missing) return { error: missing }
        if (existsSync(keptPath)) cpSync(keptPath, join(t, BOUND_DIR), { recursive: true, filter: (p) => basename(p) !== KEPT_FILE })
        return { tree: t, start: filePrints(join(t, BOUND_DIR)), written }
      }
      // With no kept setup script, every group would write its own: the first group runs alone,
      // and the groups after it start from its script.
      const firstAlone = !existsSync(join(keptPath, SETUP_FILE))
      const results = await inPool(groups, w.atOnce, firstAlone, async (g, k) => {
        const fail = (detail: string) => ({
          verdicts: g.map((s): StepVerdict => ({ id: s.id, result: 'binder-error', detail })),
          error: detail,
        })
        if (o.signal?.aborted) return fail('the run stopped before this test writer started')
        const t = await writerTree()
        if ('error' in t) return fail(t.error)
        return bind(g, `${o.label}-g${k + 1}`, (verdicts, commands) => keptAfter(kept, g, verdicts, commands), t)
      })
      // The kept tests and the rebind below run in the run's own worktree: it takes every
      // group's tests.
      if (existsSync(keptPath)) cpSync(keptPath, join(tree, BOUND_DIR), { recursive: true, filter: (p) => basename(p) !== KEPT_FILE })
      const errors = results.flatMap((r) => (r.error ? [r.error] : []))
      return { verdicts: results.flatMap((r) => r.verdicts), ...(errors.length ? { error: errors.join('; ') } : {}) }
    }

    let binderVerdicts: StepVerdict[] = []
    let error: string | undefined
    const groups = o.writers ? writerGroups(fresh, o.writers.perGroup) : []
    if (groups.length > 1) ({ verdicts: binderVerdicts, error } = await bindInGroups(groups, o.writers!))
    else if (fresh.length)
      ({ verdicts: binderVerdicts, error } = await bind(fresh, o.label, (verdicts, commands) => keptAfter(kept, fresh, verdicts, commands)))
    // The bound tests run after the binder, in the worktree the finally below removes.
    const ranBound = await runBound()
    if (o.rerunRed) binderVerdicts = await rerunFresh(binderVerdicts)
    if (o.repair) binderVerdicts = await runRepaired(binderVerdicts)
    const keptVerdicts = o.noRebind ? ranBound : await rebindReds(ranBound)
    const verdicts = inOrder(keptVerdicts, binderVerdicts)
    evidence.finish(verdicts)
    return { verdicts, costUsd, reused: haveTest.length, bound, ...(error ? { error } : {}) }
  } finally {
    // #build-folder-reap: one sweep over every folder of this run, before any of them goes.
    reap([...bases, tree, ...trees])
    for (const b of bases) rmSync(b, { recursive: true, force: true })
    for (const t of [tree, ...trees]) {
      const removed = await runGit(repo, ['worktree', 'remove', '--force', t])
      if (removed.code !== 0) {
        rmSync(t, { recursive: true, force: true })
        await runGit(repo, ['worktree', 'prune'])
      }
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

/** Write the follow-up tickets for these steps and place each one alone, in ready
 *  (#build-followup-file). Steps that do not fit in one ticket go into more. `blockedBy`: the
 *  tickets that must merge first, for a follow-up filed before its source merged. Returns the ids. */
export function fileFollowUps(
  g: Graph,
  cwd: string,
  o: {
    run: string
    of: Ticket
    steps: Step[]
    cites: string[]
    checks: string[]
    touches?: string[]
    blockedBy?: string[]
    boardPath: string
  },
): string[] {
  return splitSteps(o.steps, (steps) => followUpText({ ...o, steps }), MAX_TICKET_CHARS).map((steps) =>
    fileStepFollowUp(g, cwd, {
      run: o.run,
      of: o.of.id,
      text: followUpText({ ...o, steps }),
      title: `Follow-up for ${o.of.id}: ${steps.map((s) => s.id).join(', ')}`,
      steps: steps.map((s) => s.id),
      blockedBy: o.blockedBy,
      boardPath: o.boardPath,
    }),
  )
}

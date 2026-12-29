/**
 * #val-heldout-evidence: what each step of a held-out run saw, kept outside the run's worktree.
 *
 * Each held-out run has a folder of its own under the run's held-out folder, named by the run's
 * label. It holds an index of every step with its state, and a folder per step with the test's
 * whole output and the files the test wrote. The board reads the index while the run works
 * (#ui-board-plan-heldout), so every change is written to it at once.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { heldoutDir, stepName } from './heldout-text.ts'
import type { Step, StepVerdict } from './heldout-text.ts'

export type EvidenceState = 'waiting' | 'running' | 'pass' | 'fail' | 'not-run'
export type EvidenceStep = {
  id: string
  ticket: string
  title: string
  text: string
  state: EvidenceState
  ms?: number
  /** The step folder's files, relative to it, the output first. */
  files: string[]
}
export type EvidenceIndex = { label: string; startedAt: string; endedAt?: string; steps: EvidenceStep[] }

export const OUTPUT_FILE = 'output.txt'
const INDEX_FILE = 'index.json'

export const evidenceDir = (cwd: string, run: string) => join(heldoutDir(cwd, run), 'evidence')

/** The state a verdict gives its step: a step the binder could not run is not run, not red (#val-heldout-notrun). */
export const stateOf = (v: StepVerdict): EvidenceState => (v.result === 'pass' ? 'pass' : v.result === 'fail' ? 'fail' : 'not-run')

export type Evidence = {
  /** The folder a step's test writes its files into. */
  dirOf: (id: string) => string
  /** The step's test executes now. A step that a test writer session works on is not running. */
  running: (id: string) => void
  /** A test writer session binds the step again: its red result does not count until that ends. */
  waits: (id: string) => void
  /** A test writer session ended: the step has this verdict. A step with no output gets its detail. */
  answered: (v: StepVerdict) => void
  /** A step's test ended: its output, and the files in `from` that the test wrote. */
  ended: (id: string, v: StepVerdict, ms: number, output: string, from?: string[]) => void
  /** The run ended: each step gets its last verdict, and a step with no output gets the verdict's detail. */
  finish: (verdicts: StepVerdict[]) => void
}

export function startEvidence(cwd: string, run: string, label: string, steps: Step[], now = () => new Date()): Evidence {
  const root = join(evidenceDir(cwd, run), label)
  mkdirSync(root, { recursive: true })
  const index: EvidenceIndex = {
    label,
    startedAt: now().toISOString(),
    steps: steps.map((s) => ({
      id: s.id,
      ticket: s.ticket,
      title: stepName(s).slice(s.id.length + 1),
      text: s.text,
      state: 'waiting',
      files: [],
    })),
  }
  const byId = new Map(index.steps.map((s) => [s.id, s]))
  const dirOf = (id: string) => join(root, safeName(id))
  // A reader never sees half an index: the new one is written beside it, then moved over it.
  const save = () => {
    const tmp = join(root, `${INDEX_FILE}.tmp`)
    writeFileSync(tmp, JSON.stringify(index))
    renameSync(tmp, join(root, INDEX_FILE))
  }
  const listFiles = (id: string) => {
    const dir = dirOf(id)
    const files = existsSync(dir) ? walk(dir).map((p) => relative(dir, p)) : []
    return [...files.filter((f) => f === OUTPUT_FILE), ...files.filter((f) => f !== OUTPUT_FILE).sort()]
  }
  /** Give a step its verdict, and the verdict's detail as its output when no test left one. */
  const give = (v: StepVerdict) => {
    const s = byId.get(v.id)
    if (!s) return
    s.state = stateOf(v)
    const dir = dirOf(v.id)
    if (!existsSync(join(dir, OUTPUT_FILE))) {
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, OUTPUT_FILE), v.detail)
    }
    s.files = listFiles(v.id)
  }
  const set = (id: string, state: EvidenceState) => {
    const s = byId.get(id)
    if (!s) return
    s.state = state
    save()
  }
  save()
  return {
    dirOf,
    running: (id) => set(id, 'running'),
    waits: (id) => set(id, 'waiting'),
    answered(v) {
      give(v)
      save()
    },
    ended(id, v, ms, output, from = []) {
      const s = byId.get(id)
      if (!s) return
      const dir = dirOf(id)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, OUTPUT_FILE), output)
      for (const src of from) if (existsSync(src)) cpSync(src, join(dir, safeName(src.split(sep).pop() ?? 'files')), { recursive: true })
      s.state = stateOf(v)
      s.ms = ms
      s.files = listFiles(id)
      save()
    },
    finish(verdicts) {
      for (const v of verdicts) give(v)
      index.endedAt = now().toISOString()
      save()
    },
  }
}

/** The index of the newest held-out run of `run` whose label starts with `prefix`, or undefined. */
export function latestEvidence(cwd: string, run: string, prefix: string): EvidenceIndex | undefined {
  const dir = evidenceDir(cwd, run)
  if (!existsSync(dir)) return undefined
  let best: EvidenceIndex | undefined
  for (const label of readdirSync(dir)) {
    if (!label.startsWith(prefix)) continue
    const file = join(dir, label, INDEX_FILE)
    if (!existsSync(file)) continue
    try {
      const index = JSON.parse(readFileSync(file, 'utf8')) as EvidenceIndex
      if (!best || index.startedAt > best.startedAt) best = index
    } catch {}
  }
  return best
}

/** The path of one kept file of a step, or undefined when it is missing or lies outside the
 *  run's evidence folder. */
export function evidenceFile(cwd: string, run: string, label: string, step: string, name: string): string | undefined {
  const root = evidenceDir(cwd, run)
  const path = resolve(root, safeName(label), safeName(step), name)
  if (!path.startsWith(`${resolve(root)}${sep}`)) return undefined
  return existsSync(path) && statSync(path).isFile() ? path : undefined
}

/** A label or step id as one path part: never a separator, never `..`. */
const safeName = (s: string) => s.replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^\.+/, '_')

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    return e.isDirectory() ? walk(p) : e.isFile() ? [p] : []
  })
}

import type { HeldLine } from '@werk/board'

/** The folder of a held-out run's checkout where the binder writes its tests, its setup script and its run script (#val-heldout-binder). */
export const HELD_FOLDER = 'held-out'
/** The setting that holds the base folder's path. The binder's session and every bound test read it under this name (#val-heldout-base-env). */
export const HELD_BASE_SETTING = 'WERK_HELD_BASE'
/** The setting that holds the checkout under test, so the setup script and the tests start the checkout's own command line (#val-heldout-binder-scratch). */
export const HELD_CHECKOUT_SETTING = 'WERK_HELD_CHECKOUT'
/** The setting that overrides the binder's time limit, in milliseconds. */
export const HELD_LIMIT_SETTING = 'WERK_HELD_BINDER_LIMIT_MS'

/** One held-out step: plain Given/When/Then text with an id that is the same in every run of the ticket (#val-heldout-steps). */
export interface HeldStep {
  id: string
  text: string
}

const STEP_LINE = /^(Given|When|Then|And|But)\b/

/**
 * Reads the step author's answer. A step is a block of consecutive Given, When, Then, And or But lines; a blank line or any other line ends it.
 * A block with no Given or no Then is not a step. Ids count from 1 in the order of the answer.
 */
export function parseSteps(answer: string): HeldStep[] {
  const blocks: string[][] = []
  let current: string[] = []
  const close = () => {
    if (current.length > 0) blocks.push(current)
    current = []
  }
  for (const raw of answer.split('\n')) {
    const line = raw.trim().replace(/^[-*]\s+/, '')
    if (STEP_LINE.test(line)) current.push(line)
    else close()
  }
  close()
  return blocks
    .filter((lines) => lines[0]?.startsWith('Given') && lines.some((line) => line.startsWith('Then')))
    .map((lines, index) => ({ id: `s${index + 1}`, text: lines.join('\n') }))
}

export interface StepAuthorInput {
  whatToBuild: string
  criteria: string[]
  /** The cited cards: id, title, why and body. */
  cards: { id: string; title: string; why: string; body: string }[]
}

/** The prompt of the step author: the brief and the cited cards, and the rules of a step. It holds no code, because the author reads none. */
export function stepAuthorPrompt(input: StepAuthorInput): string {
  const lines = [
    'You write held-out test steps for one ticket. You have no tools and you read no code: you work from the brief and the cards below.',
    '',
    'Write plain Given/When/Then steps. Each step follows one path through the whole product, the way a user does. A step names only what a user does and sees: never a selector, a file, a function or a flag.',
    'A step states what the product does once the ticket is built. It never states that a capability is missing.',
    'Write each step as a block of lines that start with Given, When, Then, And or But. Leave one blank line between steps. Write nothing else: no heading, no number, no comment.',
    '',
    '## What to build',
    '',
    input.whatToBuild.trim(),
    '',
    '## Acceptance criteria',
    '',
    ...input.criteria.map((criterion) => `- ${criterion}`),
  ]
  for (const card of input.cards) {
    lines.push('', `### #${card.id} — ${card.title}`, `why: ${card.why}`)
    if (card.body.trim() !== '') lines.push(card.body.trim())
  }
  return `${lines.join('\n')}\n`
}

/** The binder's answer for one step. `cause` is the binder's own judgement of a failed step: its own error, or a feature that is missing. */
export interface BinderLine {
  step: string
  status: 'bound' | 'failed' | 'unbound'
  cause?: 'binder-error' | 'missing-feature'
  note: string
}

/** Reads the binder's report: one JSON line for each step that it handled. A line that does not parse, or names no known status, is left out. */
export function parseBinderReport(answer: string): BinderLine[] {
  const lines: BinderLine[] = []
  for (const raw of answer.split('\n')) {
    const text = raw.trim()
    if (!text.startsWith('{')) continue
    let value: unknown
    try {
      value = JSON.parse(text)
    } catch {
      continue
    }
    const item = value as Record<string, unknown>
    if (typeof item.step !== 'string' || !['bound', 'failed', 'unbound'].includes(item.status as string)) continue
    const cause = item.cause === 'binder-error' || item.cause === 'missing-feature' ? item.cause : undefined
    lines.push({
      step: item.step,
      status: item.status as BinderLine['status'],
      ...(cause ? { cause } : {}),
      note: typeof item.note === 'string' ? item.note : '',
    })
  }
  return lines
}

export interface BinderPromptInput {
  /** The steps that have no test yet. */
  steps: HeldStep[]
  /** Whether the setup script exists already. */
  hasSetup: boolean
  base: string
  checkout: string
}

/** The prompt of the binder: the rules of the role, then the steps that it binds (#val-heldout-binder, #val-heldout-binder-base). */
export function binderPrompt(input: BinderPromptInput): string {
  const lines = [
    'You bind held-out steps to tests. You run headless: you may not ask a question.',
    '',
    `Read the code of the checkout at ${input.checkout}. Write one test for each step below, in the project's own test stack, into the folder ${HELD_FOLDER}/ of that checkout. Write nothing outside that folder: a change to any other file voids your whole report.`,
    `Name each test after its step id, and write ${HELD_FOLDER}/run.sh: it takes a step id as its argument, runs that step's test, and exits 0 only when the test passes.`,
    input.hasSetup
      ? `The setup script ${HELD_FOLDER}/setup.sh exists. Change it only when a step needs a state that the base project lacks.`
      : `Write one setup script, ${HELD_FOLDER}/setup.sh. It builds the base project in the folder that $${HELD_BASE_SETTING} names, with the command line of the checkout at $${HELD_CHECKOUT_SETTING}: a project that is a git repository with a map. Run it once into that folder.`,
    `Each test copies the base project from $${HELD_BASE_SETTING} into its own new folder and works there. Use $${HELD_BASE_SETTING} and $${HELD_CHECKOUT_SETTING} from your environment: never export them yourself, never use a fixed shared folder, a script left by an earlier run, or a werk command found on the search path.`,
    '',
    'Never change the text of a step. Never make a test pass: when a step fails, record the failure and stop. Fix only your own errors, such as a typo in a locator. When an element is not found, say whether you judge it your error or a feature that is missing.',
    'Take every server port from the range $WERK_PORT_FIRST to $WERK_PORT_LAST.',
    '',
    'Answer with one JSON line for each step and nothing else on those lines: {"step":"s1","status":"bound"|"failed"|"unbound","cause":"binder-error"|"missing-feature","note":"..."}. Use "bound" when the test is written, "failed" when it ran and failed, "unbound" when you could not write it.',
    '',
    '## Steps',
  ]
  for (const step of input.steps) lines.push('', `### ${step.id}`, step.text)
  return `${lines.join('\n')}\n`
}

const BINDER_BASE_MS = 5 * 60_000
const BINDER_PER_STEP_MS = 3 * 60_000

/** The time limit of a binder session: it grows with the number of steps, so a large set does not time out where a small one would pass (#val-heldout-notrun). */
export function binderLimitMs(steps: number, env: Record<string, string | undefined> = {}): number {
  const asked = Number(env[HELD_LIMIT_SETTING])
  if (Number.isFinite(asked) && asked > 0) return asked
  return BINDER_BASE_MS + BINDER_PER_STEP_MS * steps
}

/**
 * The paths that a `git status --porcelain=v1 -z --untracked-files=all` lists outside the binder's folder. The paths are read as stored, from the
 * NUL-separated form, never from a display form that quotes unusual characters (#val-heldout-binder).
 */
export function outsideFolder(status: string, folder: string = HELD_FOLDER): string[] {
  const parts = status.split('\0').filter((part) => part !== '')
  const paths: string[] = []
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i] as string
    const code = entry.slice(0, 2)
    paths.push(entry.slice(3))
    // A rename or a copy names its origin in the next part.
    if (code[0] === 'R' || code[0] === 'C') {
      i++
      if (parts[i] !== undefined) paths.push(parts[i] as string)
    }
  }
  return paths.filter((path) => path !== folder && !path.startsWith(`${folder}/`))
}

/** The part of a test's output that the builder may read: the lines that quote the test's source or name its files are dropped, and the rest is cut to the limit. */
export function seenText(output: string, limit = 1500): string {
  const kept = output.split('\n').filter((line) => {
    // A code frame quotes the test's source: ` > 12 |   await page.click(...)`, `    |    ^`.
    if (/^\s*(>\s*)?\d+\s*\|/.test(line) || /^\s*\|\s*\^*\s*$/.test(line)) return false
    // A stack line and a line that names a file of the held-out folder point at the test's source.
    if (/^\s*at\s/.test(line) || line.includes(`${HELD_FOLDER}/`)) return false
    return true
  })
  const text = kept.join('\n').trim()
  return text.length <= limit ? text : `${text.slice(0, limit)}\n[cut]`
}

/** What a step did in one run. `not-run` is a binder that failed, a test that timed out, a setup that could not build the base, or no result. */
export type StepRun = { result: 'green' } | { result: 'red'; seen: string } | { result: 'not-run'; note: string }

/** The state of a ticket's steps that outlives a pass: which have a kept test, which a pass proved, which were red last time, and which left the gate. */
export interface HeldState {
  bound: string[]
  /** Green on the candidate and red on the base commit: the test checks something the ticket built. */
  proven: string[]
  /** Red on the last pass that ran them. */
  red: string[]
  /** The steps that left the gate, with why. They run no more, and the digest lists them. */
  left: Record<string, string>
}

export const emptyHeldState = (): HeldState => ({ bound: [], proven: [], red: [], left: {} })

export interface SettleInput {
  steps: HeldStep[]
  state: HeldState
  /** What each step that ran did on the candidate. */
  runs: Map<string, StepRun>
  /** What each step that was green did on the base commit. */
  base: Map<string, StepRun>
}

export interface Settled {
  state: HeldState
  lines: HeldLine[]
  /** The failure that goes back to the builder: the text of each red step and what its test saw. Absent when no step is red (#val-heldout-feedback). */
  failure?: string
}

/**
 * Settles the steps after a run on a candidate (#val-heldout-own). A green step is run on the base commit too: green there means it tests nothing the ticket
 * built, and it leaves the gate. A red step goes back to the builder; red again on the next pass, it leaves the gate. A not-run step stays and is tried again.
 */
export function settleSteps(input: SettleInput): Settled {
  const state: HeldState = {
    bound: [...input.state.bound],
    proven: [...input.state.proven],
    red: [...input.state.red],
    left: { ...input.state.left },
  }
  const lines: HeldLine[] = []
  const reds: { step: HeldStep; seen: string }[] = []
  const add = (step: HeldStep, result: HeldLine['result'], note = '') => lines.push({ step: step.id, text: step.text, result, note })
  for (const step of input.steps) {
    const gone = state.left[step.id]
    if (gone !== undefined) {
      add(step, 'left', gone)
      continue
    }
    const run = input.runs.get(step.id) ?? { result: 'not-run', note: 'no test was bound for it' }
    if (run.result === 'not-run') {
      add(step, 'not-run', run.note)
    } else if (run.result === 'green') {
      state.red = state.red.filter((id) => id !== step.id)
      const base = input.base.get(step.id)
      if (state.proven.includes(step.id) || base?.result === 'red') {
        if (!state.proven.includes(step.id)) state.proven.push(step.id)
        add(step, 'green')
      } else if (base?.result === 'green') {
        state.left[step.id] = 'green on the base commit too: it tests nothing the ticket built'
        add(step, 'left', state.left[step.id])
      } else add(step, 'green', 'the base commit did not run it')
    } else if (state.red.includes(step.id)) {
      state.red = state.red.filter((id) => id !== step.id)
      state.left[step.id] = `red on two passes in a row: ${run.seen}`
      add(step, 'left', state.left[step.id])
    } else {
      state.red.push(step.id)
      reds.push({ step, seen: run.seen })
      add(step, 'red', run.seen)
    }
  }
  return { state, lines, ...(reds.length > 0 ? { failure: heldFailure(reds) } : {}) }
}

/** The failure that goes back to the builder: each red step as its text, and what its test saw. Never the test's source (#val-heldout-feedback). */
export function heldFailure(reds: { step: HeldStep; seen: string }[]): string {
  const parts = reds.map(({ step, seen }) => `${step.text}\n\nThe test saw:\n${seen === '' ? '(no output)' : seen}`)
  return `${reds.length === 1 ? 'A held-out step failed.' : `${reds.length} held-out steps failed.`} Make the product do what each step says.\n\n${parts.join('\n\n---\n\n')}`
}

/** The digest lines of the steps that ended red, not run or out of the gate (#val-heldout-g2). A green step is not a line. */
export function heldDigestLines(ticket: string, lines: HeldLine[]): string[] {
  const label = { red: 'red', left: 'left the gate', 'not-run': 'not run', green: 'green' } as const
  return lines
    .filter((line) => line.result !== 'green')
    .map(
      (line) =>
        `- ${ticket} ${line.step} ${label[line.result]}: ${line.text.replaceAll('\n', ' ')}${line.note ? ` (${line.note.split('\n')[0]})` : ''}`,
    )
}

/**
 * The command that installs a target's dependencies from its lockfile, from the names of the files in its top folder. Undefined when there is nothing to install:
 * no dependency manifest, dependencies installed already, or a manifest with no lockfile (#val-heldout-install).
 */
export function installCommand(files: string[]): string[] | undefined {
  const has = (name: string) => files.includes(name)
  if (!has('package.json') || has('node_modules')) return undefined
  if (has('bun.lock') || has('bun.lockb')) return ['bun', 'install', '--frozen-lockfile']
  if (has('pnpm-lock.yaml')) return ['pnpm', 'install', '--frozen-lockfile']
  if (has('yarn.lock')) return ['yarn', 'install', '--frozen-lockfile']
  if (has('package-lock.json')) return ['npm', 'ci']
  return undefined
}

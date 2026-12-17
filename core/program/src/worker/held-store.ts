import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { emptyHeldState, HELD_FOLDER, type HeldState, type HeldStep, type StepVersions } from '@werk/build'
import { mapPaths } from '../mapfolder.ts'

/** Where a ticket's held-out files are kept: in the map's folder, outside every builder worktree (#val-heldout). */
export function heldFolder(root: string, word: string): string {
  return join(mapPaths(root).folder, HELD_FOLDER, word)
}

const stepsFile = (root: string, word: string) => join(heldFolder(root, word), 'steps.json')
const stateFile = (root: string, word: string) => join(heldFolder(root, word), 'state.json')
/** The folder that holds the bound tests, the setup script and the run script, kept for the run (#val-heldout-bind-new). */
export const testsFolder = (root: string, word: string) => join(heldFolder(root, word), 'tests')

/** The steps file: the steps, and the version of each source card that each step was written from (#val-heldout-fresh). */
export interface StepsFile {
  steps: HeldStep[]
  versions: StepVersions
}

export function readStepsFile(root: string, word: string): StepsFile | undefined {
  try {
    const file = JSON.parse(readFileSync(stepsFile(root, word), 'utf8')) as { steps: HeldStep[]; versions?: StepVersions }
    return { steps: file.steps, versions: file.versions ?? {} }
  } catch {
    return undefined
  }
}

export const readSteps = (root: string, word: string): HeldStep[] | undefined => readStepsFile(root, word)?.steps

export function writeSteps(root: string, word: string, ticket: string, steps: HeldStep[], versions: StepVersions = {}): void {
  mkdirSync(heldFolder(root, word), { recursive: true })
  writeFileSync(stepsFile(root, word), `${JSON.stringify({ ticket, steps, versions }, null, 2)}\n`)
}

export function readState(root: string, word: string): HeldState {
  try {
    return { ...emptyHeldState(), ...(JSON.parse(readFileSync(stateFile(root, word), 'utf8')) as Partial<HeldState>) }
  } catch {
    return emptyHeldState()
  }
}

export function writeState(root: string, word: string, state: HeldState): void {
  mkdirSync(heldFolder(root, word), { recursive: true })
  writeFileSync(stateFile(root, word), `${JSON.stringify(state, null, 2)}\n`)
}

/** Puts the kept tests into the held-out folder of a checkout. */
export function restoreTests(root: string, word: string, checkout: string): void {
  const from = testsFolder(root, word)
  if (existsSync(from)) cpSync(from, join(checkout, HELD_FOLDER), { recursive: true })
}

/** Puts the kept test files of one step back into the held-out folder of a checkout. */
export function restoreStepTests(root: string, word: string, checkout: string, step: string): void {
  const from = testsFolder(root, word)
  if (!existsSync(from)) return
  for (const name of readdirSync(from))
    if (name.startsWith(`${step}.`)) cpSync(join(from, name), join(checkout, HELD_FOLDER, name), { recursive: true })
}

/** Keeps the held-out folder of a checkout as the ticket's tests, in place of the kept ones. */
export function keepTests(root: string, word: string, checkout: string): void {
  const to = testsFolder(root, word)
  rmSync(to, { recursive: true, force: true })
  cpSync(join(checkout, HELD_FOLDER), to, { recursive: true })
}

/** Whether the checkout's held-out folder holds a test file for a step: a file named after the step id. */
export const hasTest = (checkout: string, step: string): boolean => {
  try {
    return readdirSync(join(checkout, HELD_FOLDER)).some((name) => name.startsWith(`${step}.`))
  } catch {
    return false
  }
}

/** Forgets the kept test and the recorded outcome of steps whose text changed, so the binder binds the new text (#val-heldout-fresh). */
export function forgetSteps(root: string, word: string, ids: string[]): void {
  if (ids.length === 0) return
  const gone = new Set(ids)
  const state = readState(root, word)
  writeState(root, word, {
    bound: state.bound.filter((id) => !gone.has(id)),
    proven: state.proven.filter((id) => !gone.has(id)),
    red: state.red.filter((id) => !gone.has(id)),
    left: Object.fromEntries(Object.entries(state.left).filter(([id]) => !gone.has(id))),
  })
  const tests = testsFolder(root, word)
  if (!existsSync(tests)) return
  for (const name of readdirSync(tests))
    if (ids.some((id) => name.startsWith(`${id}.`))) rmSync(join(tests, name), { recursive: true, force: true })
}

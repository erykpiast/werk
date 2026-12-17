import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { emptyHeldState, HELD_FOLDER, type HeldState, type HeldStep } from '@werk/build'
import { mapPaths } from '../mapfolder.ts'

/** Where a ticket's held-out files are kept: in the map's folder, outside every builder worktree (#val-heldout). */
export function heldFolder(root: string, word: string): string {
  return join(mapPaths(root).folder, HELD_FOLDER, word)
}

const stepsFile = (root: string, word: string) => join(heldFolder(root, word), 'steps.json')
const stateFile = (root: string, word: string) => join(heldFolder(root, word), 'state.json')
/** The folder that holds the bound tests, the setup script and the run script, kept for the run (#val-heldout-bind-new). */
export const testsFolder = (root: string, word: string) => join(heldFolder(root, word), 'tests')

export function readSteps(root: string, word: string): HeldStep[] | undefined {
  try {
    return (JSON.parse(readFileSync(stepsFile(root, word), 'utf8')) as { steps: HeldStep[] }).steps
  } catch {
    return undefined
  }
}

export function writeSteps(root: string, word: string, ticket: string, steps: HeldStep[]): void {
  mkdirSync(heldFolder(root, word), { recursive: true })
  writeFileSync(stepsFile(root, word), `${JSON.stringify({ ticket, steps }, null, 2)}\n`)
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

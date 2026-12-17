import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  binderLimitMs,
  binderPrompt,
  checkEnv,
  agentProjectEnv,
  HELD_BASE_SETTING,
  HELD_CHECKOUT_SETTING,
  HELD_FOLDER,
  type HeldState,
  type HeldStep,
  outsideFolder,
  type PortRange,
  parseBinderReport,
  seenText,
  type StepRun,
} from '@werk/build'
import type { Harness } from '@werk/harness-port'
import type { Runner } from '@werk/runner-port'
import { runAgent } from './agent.ts'
import type { Client } from './client.ts'
import { installDependencies, runShell } from './held-shell.ts'
import { hasTest, keepTests, restoreTests } from './held-store.ts'
import { gitMust, gitRaw, removeWorktree, tipOf, worktreeDetached } from './repo.ts'

const NO_TOKENS = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
const SETUP_LIMIT_MS = 300_000
const DEFAULT_TEST_LIMIT_MS = 300_000

export interface HeldRunInput {
  client: Client
  runner: Runner
  harness: Harness
  repo: string
  main: string
  /** The map's folder and the ticket's word: where the kept tests are. */
  root: string
  word: string
  /** The folder of the candidate's worktree. The run works on its commit in a worktree of its own. */
  candidate: string
  /** The steps to run: the ones that have not left the gate. */
  steps: HeldStep[]
  state: HeldState
  /** The pipeline step that the run's steps belong to. */
  step: string
  range: PortRange
  shots: string
  logBase: string
  signal: AbortSignal
}

export interface HeldRunOutput {
  /** What each step did on the candidate. */
  runs: Map<string, StepRun>
  /** What each step that was green and not proven did on the base commit. */
  base: Map<string, StepRun>
  /** The steps that got a kept test in this run. */
  bound: string[]
}

/** What each step answers when the run could not get as far as running it. */
const allNotRun = (steps: HeldStep[], note: string): Map<string, StepRun> => new Map(steps.map((step) => [step.id, { result: 'not-run', note }]))

/**
 * One held-out run on a candidate (#val-heldout-own): a worktree of its own for the candidate's commit, which stays until the binder session and every bound test of the run have ended
 * (#val-heldout-worktree-life). Dependencies are installed from the lockfile when nothing is installed (#val-heldout-install). The binder binds the steps that have no test yet, and its
 * report is void when it changed a file outside its folder (#val-heldout-binder). Then the setup script builds one base project, and each bound test runs against it (#val-heldout-binder-base).
 * A step that is green is run on the base commit too.
 */
export async function heldRun(input: HeldRunInput): Promise<HeldRunOutput> {
  const { client, runner, steps } = input
  const dir = mkdtempSync(join(tmpdir(), 'werk-held-'))
  const out: HeldRunOutput = { runs: new Map(), base: new Map(), bound: [] }
  const env = checkEnv(process.env, input.range)
  const testLimit = Number(process.env.WERK_HELD_TEST_LIMIT_MS) > 0 ? Number(process.env.WERK_HELD_TEST_LIMIT_MS) : DEFAULT_TEST_LIMIT_MS
  const worktrees: string[] = []
  const checkout = (commit: string, name: string): string => {
    const path = join(dir, name)
    worktreeDetached(input.repo, path, commit)
    worktrees.push(path)
    return path
  }
  const testEnv = (base: string, at: string): Record<string, string> => ({
    ...env,
    [HELD_BASE_SETTING]: base,
    [HELD_CHECKOUT_SETTING]: at,
    WERK_SHOTS_DIR: input.shots,
  })
  /** Installs, restores the kept tests, builds the base project with the setup script, and returns where the tests run. Or the reason they cannot. */
  const prepare = async (at: string, name: string): Promise<{ base: string } | { why: string }> => {
    const installed = await installDependencies(runner, at, env, input.signal)
    if (!installed.ok) return { why: `the install failed: ${installed.output}` }
    restoreTests(input.root, input.word, at)
    const base = join(dir, `${name}-base`)
    mkdirSync(base)
    const script = join(at, HELD_FOLDER, 'setup.sh')
    if (!existsSync(script)) return { why: 'the binder wrote no setup script' }
    const setup = await runShell(runner, ['sh', script], base, testEnv(base, at), SETUP_LIMIT_MS, input.signal)
    if (setup.code !== 0)
      return { why: `the setup script ${setup.timedOut ? 'timed out' : `failed with code ${setup.code}`}: ${seenText(setup.output)}` }
    return { base }
  }
  const runTests = async (at: string, base: string, ids: HeldStep[], kind: string): Promise<Map<string, StepRun>> => {
    const results = new Map<string, StepRun>()
    for (const step of ids) {
      const id = `${input.step}.${kind}-${step.id}`
      await client.stepStart(id, 'held-check', `${kind} ${step.id}`, input.step)
      const run = await runShell(runner, ['sh', join(HELD_FOLDER, 'run.sh'), step.id], at, testEnv(base, at), testLimit, input.signal)
      // A shell that cannot find the script, or cannot run it, says nothing about the product.
      const result: StepRun =
        run.timedOut || run.aborted
          ? { result: 'not-run', note: run.timedOut ? 'the test timed out' : 'the run was stopped' }
          : run.code === 0
            ? { result: 'green' }
            : run.code === 126 || run.code === 127 || run.code === null
              ? { result: 'not-run', note: `the test could not start: ${seenText(run.output)}` }
              : { result: 'red', seen: seenText(run.output) }
      results.set(step.id, result)
      await client.stepEnd(id, {
        wallMs: run.wallMs,
        result: result.result === 'red' ? 'red' : 'green',
        ...(result.result === 'red' ? { gate: 'held-out', cause: 'code' } : {}),
        ...(run.code === null ? {} : { exitCode: run.code }),
        detail: { kind: 'check', text: run.output },
      })
    }
    return results
  }

  try {
    const commit = gitMust(input.candidate, ['rev-parse', 'HEAD'])
    const wt = checkout(commit, 'candidate')
    const installed = await installDependencies(runner, wt, env, input.signal)
    if (!installed.ok) {
      out.runs = allNotRun(steps, `the install failed: ${installed.output}`)
      return out
    }
    restoreTests(input.root, input.word, wt)

    const bound = new Set(input.state.bound)
    const fresh = steps.filter((step) => !bound.has(step.id))
    const notes = new Map<string, string>()
    if (fresh.length > 0) {
      const bind = await bindSteps(input, dir, wt, fresh, notes)
      for (const id of bind) {
        bound.add(id)
        out.bound.push(id)
      }
    }
    for (const step of fresh)
      if (!bound.has(step.id)) out.runs.set(step.id, { result: 'not-run', note: notes.get(step.id) ?? 'the binder did not bind it' })

    const toRun = steps.filter((step) => bound.has(step.id))
    if (toRun.length === 0) return out
    // The kept setup script runs once, into an empty base folder, with the checkout's own command line (#val-heldout-binder-base).
    const prepared = await prepare(wt, 'candidate')
    if ('why' in prepared) {
      for (const step of toRun) out.runs.set(step.id, { result: 'not-run', note: prepared.why })
      return out
    }
    for (const [id, result] of await runTests(wt, prepared.base, toRun, 'test')) out.runs.set(id, result)

    // A green step is run on the base commit too: green there means it tests nothing the ticket built (#val-heldout-own).
    const green = toRun.filter((step) => out.runs.get(step.id)?.result === 'green' && !input.state.proven.includes(step.id))
    if (green.length > 0 && !input.signal.aborted) {
      const baseTree = checkout(tipOf(input.repo, input.main), 'main-line')
      const ready = await prepare(baseTree, 'main-line')
      if (!('why' in ready)) for (const [id, result] of await runTests(baseTree, ready.base, green, 'base')) out.base.set(id, result)
    }
    return out
  } finally {
    for (const path of worktrees) removeWorktree(input.repo, path)
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * The binder session (#val-heldout-binder): a fresh agent with the role binder and no setting of a project, in the temporary worktree, with the path of an empty base folder in
 * its environment (#val-heldout-base-env). Its time limit grows with the steps. Returns the ids of the steps that now have a kept test, and says why for the others.
 */
async function bindSteps(input: HeldRunInput, dir: string, wt: string, fresh: HeldStep[], notes: Map<string, string>): Promise<string[]> {
  const { client } = input
  const stepId = `${input.step}.binder`
  await client.stepStart(stepId, 'binder', `binder for ${fresh.length} ${fresh.length === 1 ? 'step' : 'steps'}`, input.step)
  const started = Date.now()
  const fail = (note: string) => {
    for (const step of fresh) notes.set(step.id, note)
  }
  const status = () => gitRaw(wt, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])
  const before = new Set(outsideFolder(status()))

  const base = join(dir, 'binder-base')
  mkdirSync(base)
  const controller = new AbortController()
  const onStop = () => controller.abort()
  if (input.signal.aborted) onStop()
  input.signal.addEventListener('abort', onStop, { once: true })
  let timedOut = false
  const timer = setTimeout(
    () => {
      timedOut = true
      controller.abort()
    },
    binderLimitMs(fresh.length, process.env),
  )
  const agent = await runAgent({
    role: 'binder',
    harness: input.harness,
    runner: input.runner,
    cwd: wt,
    // The binder works in no project: it gets none of a project's settings, and the base folder's path, which every command of its session has (#val-heldout-base-env).
    env: {
      ...agentProjectEnv({ base: process.env, project: {}, inProject: false, range: input.range }),
      [HELD_BASE_SETTING]: base,
      [HELD_CHECKOUT_SETTING]: wt,
    },
    prompt: binderPrompt({ steps: fresh, hasSetup: existsSync(join(wt, HELD_FOLDER, 'setup.sh')), base, checkout: wt }),
    tag: input.logBase.split('/').at(-1) as string,
    log: `${input.logBase}.binder.jsonl`,
    signal: controller.signal,
  })
  clearTimeout(timer)
  input.signal.removeEventListener('abort', onStop)

  // The rule is enforced after the session: a change outside the binder's folder voids the whole report.
  const changed = outsideFolder(status()).filter((path) => !before.has(path))
  const report = parseBinderReport(agent.text)
  let result: 'green' | 'red' = 'green'
  const bound: string[] = []
  if (changed.length > 0) {
    result = 'red'
    fail(`the binder changed ${changed.slice(0, 3).join(', ')} outside its folder: its report is void`)
  } else if (timedOut) {
    result = 'red'
    fail('the binder hit its time limit')
  } else if (!agent.ok) {
    result = 'red'
    fail(`the binder session failed: ${agent.error ?? 'no result'}`)
  } else if (!existsSync(join(wt, HELD_FOLDER, 'setup.sh')) || !existsSync(join(wt, HELD_FOLDER, 'run.sh'))) {
    fail('the binder wrote no setup script or no run script')
  } else {
    for (const step of fresh) {
      const line = report.find((entry) => entry.step === step.id)
      if (!line) notes.set(step.id, 'the binder did not report it')
      else if (line.status === 'unbound') notes.set(step.id, `the binder could not bind it: ${line.note}`)
      // A failed step is a kept test when the binder judges a feature missing. A failure that the binder judges its own error is not kept.
      else if (line.status === 'failed' && line.cause !== 'missing-feature') notes.set(step.id, `a binder error: ${line.note}`)
      else if (!hasTest(wt, step.id)) notes.set(step.id, 'the binder wrote no test file for it')
      else bound.push(step.id)
    }
    if (bound.length > 0) keepTests(input.root, input.word, wt)
  }
  await client.stepEnd(stepId, {
    wallMs: Date.now() - started,
    result,
    ...(result === 'red' ? { gate: 'held-out', cause: 'infra' } : {}),
    cost: { usd: agent.costUsd, tokens: NO_TOKENS },
    detail: { kind: 'transcript', text: agent.text },
  })
  return bound
}

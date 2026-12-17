import { createClaudeCodeHarness } from '@werk/harness-claude-code'
import { createLocalRunner } from '@werk/runner-local'
import { readConnection } from '../connection.ts'
import { call } from '../wire-client.ts'
import { createBaseline } from './baseline.ts'
import { CoreGone, createClient } from './client.ts'
import type { WorkerContext } from './context.ts'
import { gateHarness } from './gate.ts'
import { runLoop } from './loop.ts'
import { createPortRegistry, portSettings } from './ports.ts'
import { placePhase } from './plan.ts'
import { mainLine } from './repo.ts'

/**
 * The pipeline worker: a program that a runner starts, and that reads and writes the board, the map and the pipeline log only through the core's wire protocol
 * (#how-arch-pipeline-worker). It runs the merge loop of one run. Returns the exit code.
 */
export async function runWorker(options: {
  baseUrl: string
  root: string
  run: string
  subtree: string
  /** The run's budget in dollars, set by the start that made the run. */
  budget?: number
  /** The plan of a Build press: the process places the ticket folder first, runs the merge loop, and records the plan's end (#ui-build-button). */
  plan?: string
  out(text: string): void
  err(text: string): void
}): Promise<number> {
  const client = createClient(options.baseUrl, options.run)
  const abort = new AbortController()
  const stop = () => abort.abort()
  process.on('SIGTERM', stop)
  process.on('SIGINT', stop)
  try {
    const { target } = await call(options.baseUrl, 'board.target', {})
    if (!target) {
      options.err('werk worker: the project has no target: run `werk target <path>`\n')
      return 2
    }
    const ports = portSettings(process.env)
    const main = mainLine(target)
    const runner = createLocalRunner()
    const registry = createPortRegistry(ports.dir, ports.pool)
    const ctx: WorkerContext = {
      root: options.root,
      run: options.run,
      subtree: options.subtree,
      ...(options.plan === undefined ? {} : { plan: options.plan }),
      ...(options.budget === undefined ? {} : { budget: options.budget }),
      repo: target,
      main,
      client,
      harness: gateHarness(createClaudeCodeHarness(), () => readConnection(options.root), abort.signal),
      connection: () => readConnection(options.root),
      runner,
      ports: registry,
      signal: abort.signal,
      log: (line) => options.out(`${line}\n`),
      returned: new Map(),
      breaks: new Map(),
      conflicts: new Map(),
      outside: new Map(),
      waiters: { count: 0 },
      baseline: createBaseline({ repo: target, main, runner, ports: registry, client, signal: abort.signal }),
    }
    if (options.plan === undefined) return (await runLoop(ctx)) === 'ended' ? 0 : 1
    return await runPlan(ctx, options.plan, options.baseUrl, abort.signal)
  } catch (error) {
    if (error instanceof CoreGone) {
      options.err(`werk worker: ${error.message}\n`)
      return 3
    }
    options.err(`werk worker: ${(error as Error).message}\n`)
    return 2
  } finally {
    process.off('SIGTERM', stop)
    process.off('SIGINT', stop)
  }
}

/** The end of a plan that a person stopped, and of one that stopped for its own reason: the stop of the loop is on its run. */
const STOPPED = 'stopped by a person'

/** The process of a Build press: the place step, then the merge loop over the placed tickets, then the plan's end (#ui-board-plan-events). */
async function runPlan(ctx: WorkerContext, plan: string, baseUrl: string, signal: AbortSignal): Promise<number> {
  const { client } = ctx
  const placed = await placePhase({ baseUrl, client, plan, subtree: ctx.subtree, log: ctx.log })
  if (!placed.ok) {
    await client.record({ type: 'board:plan-ended', plan, result: 'failed', reason: placed.reason })
    ctx.log(`plan ${plan} failed: ${placed.reason}`)
    return 1
  }
  for (const line of placed.lines) ctx.log(line)
  if (signal.aborted) {
    await client.record({ type: 'board:plan-ended', plan, result: 'stopped', reason: STOPPED })
    return 1
  }
  const end = await runLoop(ctx)
  if (end === 'ended') {
    await client.record({ type: 'board:plan-ended', plan, result: 'ok', reason: 'the run ended and G2 is open' })
    return 0
  }
  const run = (await client.board()).runs.find((each) => each.id === ctx.run)
  await client.record({ type: 'board:plan-ended', plan, result: 'stopped', reason: signal.aborted ? STOPPED : (run?.stopped ?? 'the loop stopped') })
  return 1
}

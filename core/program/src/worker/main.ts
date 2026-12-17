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
    return (await runLoop(ctx)) === 'ended' ? 0 : 1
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

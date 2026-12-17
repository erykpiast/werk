import { join } from 'node:path'
import { createLocalRunner } from '@werk/runner-local'
import type { Runner, RunnerProcess } from '@werk/runner-port'
import { isAlive } from './lock.ts'

const CLI_PATH = join(import.meta.dir, 'cli.ts')

/** How long a worker has to close its sessions and write its stop, after the polite signal. */
export const STOP_GRACE_MS = 15000

/** Where the pipeline worker of a run lives: the core starts it through a runner and stops it again (#how-arch-pipeline-worker). */
export interface WorkerHost {
  /**
   * Starts the worker of a run over a subtree, with the run's budget in dollars when it has one. `onExit` runs when its process is gone, with the exit code. A
   * worker that `outlive`s the core is started with no pipes and is not stopped with the core: the fresh worker of a dead build goes on when the server that
   * started it goes (#build-died). A worker with a `plan` places the subtree's ticket folder first and records the plan in the board log (#ui-build-button).
   */
  start(
    run: string,
    subtree: string,
    onExit: (code: number | null, output: string) => void,
    options?: { outlive?: boolean; budget?: number; plan?: string },
  ): Promise<void>
  /**
   * Asks the worker of a run to stop and waits until it is gone. A worker this host started stops through its runner handle; any other, such as one
   * that an earlier core started, stops by its process id. Either way the signal goes to the whole process group of the worker, which it leads
   * (#ui-board-plan-stop). A process that does not stop in the grace period is killed.
   */
  stop(run: string, pid: number): Promise<void>
  /** Stops every worker this host started. */
  stopAll(): Promise<void>
  /** Whether a worker that this host started still runs. A core with a live worker does not stop for being idle. */
  busy(): boolean
}

/** Signals the process group that a worker leads, or the worker alone when it leads none. False when nothing is there to signal. */
function signalGroup(pid: number, signal: NodeJS.Signals): boolean {
  try {
    process.kill(-pid, signal)
    return true
  } catch {
    try {
      process.kill(pid, signal)
      return true
    } catch {
      return false
    }
  }
}

export function createWorkerHost(root: string, runner: Runner = createLocalRunner()): WorkerHost {
  const live = new Map<string, RunnerProcess>()
  // A worker that outlives the core is not stopped with the core, but a stop of it by this host still waits for its exit handler, so a late handler never settles a run that started again.
  const detached = new Map<string, RunnerProcess>()
  return {
    async start(run, subtree, onExit, options = {}) {
      const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined))
      const proc = await runner.start({
        cmd: [
          process.execPath,
          CLI_PATH,
          'worker',
          run,
          subtree,
          ...(options.budget === undefined ? [] : ['--budget', String(options.budget)]),
          ...(options.plan === undefined ? [] : ['--plan', options.plan]),
        ],
        cwd: root,
        env,
        ...(options.outlive ? { background: true } : {}),
      })
      if (options.outlive) detached.set(run, proc)
      else live.set(run, proc)
      // The pipes must be read, or a worker that prints a lot would stop on a full pipe.
      let output = ''
      void (async () => {
        for await (const chunk of proc.output()) output = (output + chunk.text).slice(-2000)
      })()
      void proc.exited.then((code) => {
        if (live.get(run) === proc) live.delete(run)
        if (detached.get(run) === proc) detached.delete(run)
        onExit(code, output)
      })
    },
    async stop(run, pid) {
      const handle = live.get(run) ?? detached.get(run)
      if (handle) return handle.stop(STOP_GRACE_MS)
      // The worker leads its own process group: the signal reaches the writers it started, and the loop ends each builder group itself.
      if (!signalGroup(pid, 'SIGTERM')) return
      const deadline = Date.now() + STOP_GRACE_MS
      while (isAlive(pid) && Date.now() < deadline) await Bun.sleep(25)
      if (isAlive(pid)) signalGroup(pid, 'SIGKILL')
    },
    async stopAll() {
      await Promise.all([...live.values()].map((proc) => proc.stop(STOP_GRACE_MS)))
    },
    busy: () => live.size > 0,
  }
}

import type { ConnectionState } from '@werk/build'
import type { Harness } from '@werk/harness-port'
import type { Runner } from '@werk/runner-port'
import type { Baseline } from './baseline.ts'
import type { Client } from './client.ts'
import type { PortRegistry } from './ports.ts'

/** What the loop holds for the whole run. */
export interface WorkerContext {
  /** The folder of the project's map. */
  root: string
  run: string
  subtree: string
  /** The plan whose process runs this loop: the run records it (#ui-board-plan-id). */
  plan?: string
  /** The budget this start gave the run, in dollars. A resume gives none, and the run keeps the one it has (#build-run-budget). */
  budget?: number
  /** The target repository, and its main line. */
  repo: string
  main: string
  client: Client
  harness: Harness
  runner: Runner
  /** Gives each tree that the loop checks in its own range of ports (#build-tree-ports). */
  ports: PortRegistry
  /** The shared connection status as it reads now (#build-offline-status). */
  connection(): ConnectionState
  /** Aborts when the loop is told to stop. */
  signal: AbortSignal
  log(line: string): void
  /** The failure of a ticket that came back from the merge queue, for the first pass of its next build. */
  returned: Map<string, string>
  /** How many times the build of a ticket broke for a reason outside its passes, in this run of the loop. */
  breaks: Map<string, number>
  /** How many times in a row the merge of a ticket conflicted in this run of the loop. A ticket with a conflict merges before the others when it is green again, and the tenth in a row parks it (#build-conflict). */
  conflicts: Map<string, number>
  /** How many times in a row the build of a ticket ended outside its code, in this run of the loop. The third parks it as stuck (#build-watchdog). */
  outside: Map<string, number>
  /** How many builds wait for a healthy machine now. The loop starts no build while any waits (#build-machine-healthy). */
  waiters: { count: number }
  /** The checks on the base commit, whose results the builds of the run share (#build-baseline). */
  baseline: Baseline
}

/** The loop ends here without ending the run: its tickets go back to ready, and a start of the run resumes it (#build-column-live). */
export class LoopStop extends Error {}

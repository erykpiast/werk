import type { Harness } from '@werk/harness-port'
import type { Runner } from '@werk/runner-port'
import type { Client } from './client.ts'
import type { PortRegistry } from './ports.ts'

/** What the loop holds for the whole run. */
export interface WorkerContext {
  /** The folder of the project's map. */
  root: string
  run: string
  subtree: string
  /** The target repository, and its main line. */
  repo: string
  main: string
  client: Client
  harness: Harness
  runner: Runner
  /** Gives each tree that the loop checks in its own range of ports (#build-tree-ports). */
  ports: PortRegistry
  /** Aborts when the loop is told to stop. */
  signal: AbortSignal
  log(line: string): void
  /** The failure of a ticket that came back from the merge queue, for the first pass of its next build. */
  returned: Map<string, string>
  /** How many times the build of a ticket broke for a reason outside its passes, in this run of the loop. */
  breaks: Map<string, number>
  /** How many times the merge of a ticket conflicted since it last merged. A ticket with a conflict merges before the others when it is green again (#build-conflict). */
  conflicts: Map<string, number>
}

/** The loop ends here without ending the run: its tickets go back to ready, and a start of the run resumes it (#build-column-live). */
export class LoopStop extends Error {}

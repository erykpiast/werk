import type { ConnectionState } from '@werk/build'
import type { Harness } from '@werk/harness-port'
import { waitUntilUp } from '../connection.ts'

/**
 * A harness that starts no session while the connection status says down (#build-offline-wait). Every model session of the worker starts through the harness,
 * so the builder, the grader, the reviewer, the step author, the binder and the run review all wait here, while checks and merges never touch it. The wait has
 * no time limit: it ends when the status does not say down, or when the loop is stopped (#build-offline-no-limit). The session that starts after the wait is a
 * fresh one, never a resumed one (#build-offline-resume).
 */
export function gateHarness(harness: Harness, read: () => ConnectionState, signal: AbortSignal, pollMs?: number): Harness {
  return {
    name: harness.name,
    capabilities: harness.capabilities,
    async start(options, runner) {
      await waitUntilUp(read, signal, pollMs)
      return harness.start(options, runner)
    },
  }
}

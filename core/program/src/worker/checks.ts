import { checkEnv, type PortRange } from '@werk/build'
import type { Runner } from '@werk/runner-port'

export interface CheckRun {
  target: string
  /** The exit code, or null when a signal ended the run. */
  code: number | null
  output: string
  wallMs: number
  /** The check could not run: no make, no such target, a missing tool, or a crash by a signal. Its failure says nothing about the ticket's code. */
  couldNotRun: boolean
  /** A stop of the loop ended the check before it finished. */
  aborted: boolean
}

const OUTPUT_LIMIT = 1_000_000
/** What make says when the project has no such target, and what a shell says when it has no such program or a recipe's program is missing. */
const NOT_RUNNABLE = /No rule to make target|make: command not found|make: not found|No targets specified|command not found|Error 127/

/**
 * Runs one make target of the project in a folder, and reads its exit code (#pipe-check-make). The output is for the agent that reads the failure.
 * The check starts with no setting that names a project and with the port range of its tree (#build-check-env, #build-tree-ports), and with the settings the caller adds, such as the folder of a pass's screenshots (#pipe-visual-shots). It runs in a process
 * group of its own, and every process left in the group is killed when the check exits (#build-check-reap).
 */
export async function runCheck(
  runner: Runner,
  cwd: string,
  target: string,
  signal: AbortSignal,
  range?: PortRange,
  extraEnv: Record<string, string> = {},
): Promise<CheckRun> {
  const started = Date.now()
  let proc: Awaited<ReturnType<Runner['start']>>
  try {
    proc = await runner.start({ cmd: ['make', target], cwd, env: { ...checkEnv(process.env, range), ...extraEnv }, reapOnExit: true })
  } catch (error) {
    return {
      target,
      code: null,
      output: `cannot start make: ${(error as Error).message}`,
      wallMs: Date.now() - started,
      couldNotRun: true,
      aborted: false,
    }
  }
  let output = ''
  const reading = (async () => {
    for await (const chunk of proc.output()) if (output.length < OUTPUT_LIMIT) output += chunk.text
  })()
  const stop = () => void proc.stop(2000)
  if (signal.aborted) stop()
  signal.addEventListener('abort', stop, { once: true })
  const code = await proc.exited
  await reading
  signal.removeEventListener('abort', stop)
  const aborted = signal.aborted
  return {
    target,
    code,
    output,
    wallMs: Date.now() - started,
    couldNotRun: !aborted && (code === null || (code !== 0 && NOT_RUNNABLE.test(output))),
    aborted,
  }
}

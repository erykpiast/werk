import type { Runner } from '@werk/runner-port'

/** The settings that a check keeps. Every other setting of werk stays out of a check run (#build-check-env); the port range is what a test server needs. */
const KEPT = new Set(['WERK_PORT_FIRST', 'WERK_PORT_LAST', 'WERK_TEST_TIMEOUT_MS'])

export function checkEnv(env: Record<string, string | undefined>): Record<string, string> {
  const clean: Record<string, string> = {}
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) continue
    if (name.startsWith('WERK_') && !KEPT.has(name)) continue
    clean[name] = value
  }
  return clean
}

export interface CheckRun {
  target: string
  /** The exit code, or null when a signal ended the run. */
  code: number | null
  output: string
  wallMs: number
  /** The check could not run: no make, or no such target. Its failure says nothing about the ticket's code. */
  couldNotRun: boolean
  /** A stop of the loop ended the check before it finished. */
  aborted: boolean
}

const OUTPUT_LIMIT = 1_000_000
/** What make says when the project has no such target, and what a shell says when it has no such program. */
const NOT_RUNNABLE = /No rule to make target|make: command not found|make: not found|No targets specified/

/** Runs one make target of the project in a folder, and reads its exit code (#pipe-check-make). The output is for the agent that reads the failure. */
export async function runCheck(runner: Runner, cwd: string, target: string, signal: AbortSignal): Promise<CheckRun> {
  const started = Date.now()
  let proc: Awaited<ReturnType<Runner['start']>>
  try {
    proc = await runner.start({ cmd: ['make', target], cwd, env: checkEnv(process.env) })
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
  return { target, code, output, wallMs: Date.now() - started, couldNotRun: !aborted && code !== 0 && NOT_RUNNABLE.test(output), aborted }
}

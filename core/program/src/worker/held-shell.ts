import { readdirSync } from 'node:fs'
import { installCommand } from '@werk/build'
import type { Runner } from '@werk/runner-port'

const OUTPUT_LIMIT = 200_000

export interface ShellRun {
  code: number | null
  output: string
  wallMs: number
  /** The time limit, not the command, ended it. */
  timedOut: boolean
  aborted: boolean
}

/** Runs one command to its end, with a time limit, in a process group that is reaped when it exits (#build-check-reap). */
export async function runShell(
  runner: Runner,
  cmd: string[],
  cwd: string,
  env: Record<string, string>,
  limitMs: number,
  signal: AbortSignal,
): Promise<ShellRun> {
  const started = Date.now()
  let proc: Awaited<ReturnType<Runner['start']>>
  try {
    proc = await runner.start({ cmd, cwd, env, reapOnExit: true })
  } catch (error) {
    return { code: null, output: `cannot start ${cmd[0]}: ${(error as Error).message}`, wallMs: 0, timedOut: false, aborted: false }
  }
  let output = ''
  const reading = (async () => {
    for await (const chunk of proc.output()) if (output.length < OUTPUT_LIMIT) output += chunk.text
  })()
  let timedOut = false
  const stop = () => void proc.stop(2000)
  const timer = setTimeout(() => {
    timedOut = true
    stop()
  }, limitMs)
  if (signal.aborted) stop()
  signal.addEventListener('abort', stop, { once: true })
  const code = await proc.exited
  await reading
  clearTimeout(timer)
  signal.removeEventListener('abort', stop)
  return { code, output, wallMs: Date.now() - started, timedOut, aborted: signal.aborted }
}

/** Installs a checkout's dependencies from its lockfile when it has a manifest and nothing installed (#val-heldout-install). Returns the output of a failed install. */
export async function installDependencies(
  runner: Runner,
  cwd: string,
  env: Record<string, string>,
  signal: AbortSignal,
  limitMs = 600_000,
): Promise<{ ok: true } | { ok: false; output: string }> {
  const cmd = installCommand(readdirSync(cwd))
  if (!cmd) return { ok: true }
  const run = await runShell(runner, cmd, cwd, env, limitMs, signal)
  return run.code === 0
    ? { ok: true }
    : { ok: false, output: `${cmd.join(' ')} ${run.timedOut ? 'timed out' : `failed with code ${run.code}`}\n${run.output}`.slice(-2000) }
}

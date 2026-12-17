import { cpus, loadavg } from 'node:os'
import { anotherRound, checkEnv, type PortRange, testLimitMs } from '@werk/build'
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
  /** How many rounds of its time limit the check ran, and whether it was killed at the end of the last (#build-check-load-limit). */
  rounds: number
  timedOut: boolean
}

/** The time limit of one round of a check, in milliseconds. A person's own setting wins. */
export const CHECK_LIMIT_SETTING = 'WERK_CHECK_LIMIT_MS'
export const DEFAULT_CHECK_LIMIT_MS = 600_000

/** The one-minute load of the machine per processor. */
export const loadPerCpu = (): number => (loadavg()[0] ?? 0) / Math.max(1, cpus().length)

/** What a caller may stand in for: the time limit of a round, and the reading of the load. */
export interface CheckOptions {
  limitMs?: number
  load?: () => number
}

const limitOf = (env: Record<string, string | undefined>): number => {
  const asked = Number(env[CHECK_LIMIT_SETTING])
  return Number.isFinite(asked) && asked > 0 ? asked : DEFAULT_CHECK_LIMIT_MS
}

const OUTPUT_LIMIT = 1_000_000
/** What make says when the project has no such target, and what a shell says when it has no such program or a recipe's program is missing. */
const NOT_RUNNABLE = /No rule to make target|make: command not found|make: not found|No targets specified|command not found|Error 127/

/**
 * Runs one make target of the project in a folder, and reads its exit code (#pipe-check-make). The output is for the agent that reads the failure.
 * The check starts with no setting that names a project and with the port range of its tree (#build-check-env, #build-tree-ports), and with the settings the caller adds, such as the folder of a pass's screenshots (#pipe-visual-shots). It runs in a process
 * group of its own, and every process left in the group is killed when the check exits (#build-check-reap).
 *
 * A check that reaches its time limit while the machine is busy runs another round, up to three in all. Otherwise it is killed, and the kill is check
 * infrastructure that names the time it ran (#build-check-load-limit). The unit tests of the check get a per-test limit from the load as the check starts, unless a person
 * set one (#build-test-limit-load).
 */
export async function runCheck(
  runner: Runner,
  cwd: string,
  target: string,
  signal: AbortSignal,
  range?: PortRange,
  extraEnv: Record<string, string> = {},
  options: CheckOptions = {},
): Promise<CheckRun> {
  const started = Date.now()
  const load = options.load ?? loadPerCpu
  const limitMs = options.limitMs ?? limitOf(process.env)
  const base = checkEnv(process.env, range)
  if (!base.WERK_TEST_TIMEOUT_MS) base.WERK_TEST_TIMEOUT_MS = String(testLimitMs(load()))
  let proc: Awaited<ReturnType<Runner['start']>>
  try {
    proc = await runner.start({ cmd: ['make', target], cwd, env: { ...base, ...extraEnv }, reapOnExit: true })
  } catch (error) {
    return {
      target,
      code: null,
      output: `cannot start make: ${(error as Error).message}`,
      wallMs: Date.now() - started,
      couldNotRun: true,
      aborted: false,
      rounds: 0,
      timedOut: false,
    }
  }
  let output = ''
  const reading = (async () => {
    for await (const chunk of proc.output()) if (output.length < OUTPUT_LIMIT) output += chunk.text
  })()
  const stop = () => void proc.stop(2000)
  if (signal.aborted) stop()
  signal.addEventListener('abort', stop, { once: true })
  // The end of a round reads the load: a busy machine gives the check another round, and a quiet one, or the third round, kills it.
  let rounds = 1
  let timedOut = false
  const round = (): ReturnType<typeof setTimeout> =>
    setTimeout(() => {
      if (anotherRound(rounds, load())) {
        rounds++
        timer = round()
        return
      }
      timedOut = true
      stop()
    }, limitMs)
  let timer = round()
  const code = await proc.exited
  clearTimeout(timer)
  await reading
  signal.removeEventListener('abort', stop)
  const aborted = signal.aborted
  const ran = Date.now() - started
  if (timedOut && !aborted)
    output += `\ncheck infrastructure: make ${target} was killed at its time limit after ${Math.round(ran / 1000)} s, ${rounds} round${rounds === 1 ? '' : 's'} of ${Math.round(limitMs / 1000)} s\n`
  return {
    target,
    code,
    output,
    wallMs: ran,
    couldNotRun: !aborted && (timedOut || code === null || (code !== 0 && NOT_RUNNABLE.test(output))),
    aborted,
    rounds,
    timedOut: timedOut && !aborted,
  }
}

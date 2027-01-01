/**
 * The build loop prototype. See #build-stateless.
 *
 * One new `claude -p` per pass. It gets the brief, the decided cards, the checks, and the
 * last failure, and nothing else. The loop commits after every pass, so the repository —
 * `git log`, `git diff` — is the only memory between passes. There is no long-session mode:
 * it is the fallback of #build-stateless's kill criterion (#lp-stateless:long).
 *
 * The loop runs the checks itself after the agent exits. That run is the verdict, even if
 * the agent ran the checks too. No grader step: checks only.
 *
 * The worktree is based on a snapshot of the working tree, not on HEAD: tracked edits and
 * untracked files that .gitignore allows are included. The branch `werk-loop/<id>` is kept
 * after the run, so `git diff <base> werk-loop/<id>` shows what the agents did.
 */
import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { backgroundBrowserEnv, withoutWerkSettings } from './instructions.ts'
import { loadPerCore, nextCheckRound } from './load.ts'
import { psTreeProbe } from './overseer.ts'
import type { ProcessProbe } from './overseer.ts'
import { quietMark } from './overseer-text.ts'
import type { QuietMark } from './overseer-text.ts'
import { portsOrNone } from './ports.ts'
import { runGit, runHeadless } from './prototype.ts'
import { atEnd, killTree, reap } from './reap.ts'
import { isTestCheck } from './rubric.ts'
import { TEST_LIMIT_MS } from './test-runs.ts'
import { freshPrompt, tail, type CheckResult } from './loop-prompt.ts'
import type { GraphNode } from './types.ts'

export {
  decidedClosure,
  FAILURE_CHARS,
  freshPrompt,
  NO_QUESTIONS,
  renderCards,
  tail,
  type CheckResult,
} from './loop-prompt.ts'
import { trackProcess } from './journal-process.ts'

export type PassRecord = {
  run: string
  pass: number
  at: string
  ms: number
  costUsd?: number
  turns?: number
  agentError?: string
  commit?: string
  checks: Array<Omit<CheckResult, 'tail'>>
  green: boolean
}

export type LoopResult = {
  run: string
  base: string
  branch: string
  passes: number
  green: boolean
  costUsd: number
  ms: number
  log: string
  error?: string
}

export const CHECK_TIMEOUT_MS = 5 * 60 * 1000
/** #build-check-silent: how long a check may write nothing and use no CPU before it is stuck. */
export const CHECK_SILENCE_MS = 2 * 60 * 1000

/** The two limits a person can set for a check, which the builder is told too. A silence limit of
 *  0 turns the silence rule off, for a check whose work runs outside its own processes. */
export const testLimitMs = () => Number(process.env.WERK_TEST_TIMEOUT_MS ?? TEST_LIMIT_MS)
export const checkSilenceMs = () => Number(process.env.WERK_CHECK_SILENCE_MS ?? CHECK_SILENCE_MS)

/** Stage everything. A worktree installs its own node_modules (#build-tree-install), and a
 *  target's .gitignore may not list it, so it is unstaged again: never committed. */
export async function addAll(cwd: string, env?: Record<string, string>): Promise<{ code: number; stderr: string }> {
  const add = await runGit(cwd, ['add', '-A'], env)
  if (add.code !== 0) return add
  return runGit(cwd, ['rm', '-r', '-q', '--cached', '--ignore-unmatch', 'node_modules'], env)
}

/** A commit of the working tree as it stands, made through a private index, so the user's
 *  index, branch, and files are not touched. */
export async function snapshot(cwd: string, run: string): Promise<string> {
  const env = { GIT_INDEX_FILE: join(tmpdir(), `werk-loop-index-${run}`) }
  try {
    await runGit(cwd, ['read-tree', 'HEAD'], env)
    const add = await addAll(cwd, env)
    if (add.code !== 0) throw new Error(`git add failed: ${add.stderr.trim()}`)
    const tree = await runGit(cwd, ['write-tree'], env)
    if (tree.code !== 0) throw new Error(`git write-tree failed: ${tree.stderr.trim()}`)
    const commit = await runGit(cwd, ['commit-tree', tree.stdout.trim(), '-p', 'HEAD', '-m', `werk loop ${run}: base snapshot`])
    if (commit.code !== 0) throw new Error(`git commit-tree failed: ${commit.stderr.trim()}`)
    return commit.stdout.trim()
  } finally {
    rmSync(env.GIT_INDEX_FILE, { force: true })
  }
}

/** A worktree gets dependencies of its own, installed from its lockfile (#build-tree-install).
 *  A link to the main checkout's node_modules lets an install inside the worktree rewrite the
 *  checkout's workspace links to point into the worktree. Returns the failure text, or
 *  undefined when the install worked or the tree has no package manifest. */
export async function installDependencies(tree: string, signal?: AbortSignal): Promise<string | undefined> {
  if (!existsSync(join(tree, 'package.json'))) return undefined
  const r = await runCheck(tree, 'bun install --frozen-lockfile', undefined, signal)
  return r.ok ? undefined : `installing the target's dependencies failed: ${r.tail}`
}

/** One check: a shell command, its exit code the whole verdict (#pipe-check-layers). It runs in its
 *  own process group, and a cap or a stop kills its whole process tree, so a test runner under
 *  `make` and its workers go too (#build-check-reap). `extra` adds
 *  settings to its environment, such as the pass's screenshot folder (#pipe-visual-shots).
 *  The limit of a test check is hard (#build-check-time-hard), and so is the limit of one unit
 *  test, which the check gets in its environment. Any other command that reaches its limit on a
 *  busy machine runs another round, up to MAX_CHECK_ROUNDS (#build-check-load-limit). A check
 *  that writes nothing and uses no CPU for the silence limit ends early (#build-check-silent).
 *  `load` reads the machine. */
export function runCheck(
  cwd: string,
  cmd: string,
  timeoutMs = CHECK_TIMEOUT_MS,
  signal?: AbortSignal,
  extra: Record<string, string> = {},
  load = loadPerCore,
  o: { extend?: boolean; silenceMs?: number; probe?: ProcessProbe } = {},
): Promise<CheckResult> {
  const extend = o.extend ?? !isTestCheck(cmd)
  const silenceMs = o.silenceMs ?? checkSilenceMs()
  const probe = o.probe ?? psTreeProbe
  const start = Date.now()
  return new Promise((resolve) => {
    // #build-check-env: a check tests the code in `cwd`. It never writes this project's map or
    // board, and this werk's dev mode never changes what it tests.
    const env = withoutWerkSettings(process.env)
    // #build-tree-ports: the tree's own range of ports, so parallel trees never share one.
    const ports = portsOrNone(cwd)
    // #build-check-time-hard: the limit of one unit test, the same on a busy machine.
    const testLimit = { WERK_TEST_TIMEOUT_MS: String(testLimitMs()) }
    const proc = spawn('sh', ['-c', cmd], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...backgroundBrowserEnv({ ...testLimit, ...env, ...ports, ...extra }), CI: 'true' },
      detached: true,
    })
    // #prin-log: the output is written as it comes, so it stays when werk dies during the check.
    trackProcess(proc, { what: 'check', cmd: 'sh', args: ['-c', cmd], cwd, stdout: true })
    let out = ''
    let killed: string | undefined
    let atLimit = false
    let silent = false
    let ended = false
    const kill = (why: string) => {
      killed = why
      killTree(proc.pid)
    }
    // A check is in a group of its own, so a signal to this process does not reach it.
    const gone = atEnd(() => killTree(proc.pid))
    let rounds = 1
    let timer: ReturnType<typeof setTimeout>
    const stopAtLimit = (why: string) => {
      atLimit = true
      kill(why)
    }
    const arm = () =>
      (timer = setTimeout(() => {
        if (extend && nextCheckRound(rounds, load())) {
          rounds++
          return arm()
        }
        stopAtLimit(`killed after ${timeoutMs * rounds}ms`)
      }, timeoutMs))
    arm()
    // #build-check-silent: silence alone proves nothing, because a test runner can be quiet for
    // long and healthy. So the check's processes must use no CPU for the same time.
    let wroteAt = Date.now()
    let mark: QuietMark | undefined
    let sampling = false
    const sampleMs = Math.min(5000, Math.max(20, silenceMs / 10))
    const watch =
      silenceMs > 0
        ? setInterval(async () => {
            // A check that wrote just now is not stuck, so no sample is spent on it.
            if (sampling || killed || proc.pid === undefined || Date.now() - wroteAt < sampleMs) return
            sampling = true
            const s = await probe.sample(proc.pid)
            sampling = false
            if (ended || killed) return
            // A failed read is unknown: it stops nothing, and the window starts again.
            if (s.error !== undefined) {
              mark = undefined
              return
            }
            const now = Date.now()
            mark = quietMark(mark, { cpuMs: s.cpuMs, now, lastOutput: wroteAt, silenceMs })
            if (now - mark.at >= silenceMs) {
              silent = true
              stopAtLimit(`killed after ${silenceMs}ms with no output and no processor use`)
            }
          }, sampleMs)
        : undefined
    const onAbort = () => kill('stopped')
    signal?.addEventListener('abort', onAbort)
    const wrote = (d: Buffer) => {
      out += d
      wroteAt = Date.now()
    }
    proc.stdout.on('data', wrote)
    proc.stderr.on('data', wrote)
    const done = (r: CheckResult) => {
      ended = true
      clearTimeout(timer)
      clearInterval(watch)
      signal?.removeEventListener('abort', onAbort)
      gone()
      resolve(r)
    }
    proc.on('error', (e) =>
      done({ cmd, ok: false, code: -1, ms: Date.now() - start, tail: e.message, output: e.message, infra: `did not start: ${e.message}` }),
    )
    proc.on('exit', (code) => {
      // #build-check-reap: a check that exits leaves no process behind. A test server or a
      // watcher that the check started stays in the check's process group, so the group goes,
      // with what a member of it started elsewhere, and leaked children cannot pile up until
      // the machine refuses to fork.
      // A check that werk killed at a limit left nothing of its own accord, so only an end of
      // its own counts what stayed (#build-run-monitor).
      const left = killTree(proc.pid, { exited: true }).length
      const text = killed ? `${out}\n[${killed}]` : out
      // #ms-fail-cause: the shell's own codes for a command it could not find or run. A stop
      // by the person is not the check's fault, so only a limit counts.
      const infra = atLimit ? killed : code === 127 ? 'command not found' : code === 126 ? 'command not executable' : undefined
      done({
        cmd,
        ok: !killed && code === 0,
        code: code ?? -1,
        ms: Date.now() - start,
        tail: tail(text),
        output: text,
        ...(infra ? { infra } : {}),
        ...(atLimit ? { limit: true as const } : {}),
        ...(silent ? { silent: true as const } : {}),
        ...(left && !killed ? { left } : {}),
      })
    })
  })
}

export async function loop(
  cwd: string,
  opts: { brief: string; cards: GraphNode[]; checks: string[]; cap: number; passTimeoutMs: number; run?: string },
): Promise<LoopResult> {
  const run = opts.run ?? String(Date.now())
  const branch = `werk-loop/${run}`
  const runsDir = join(cwd, '.werk', 'runs')
  const agentDir = join(runsDir, run)
  const log = join(runsDir, `${run}.jsonl`)
  mkdirSync(agentDir, { recursive: true })
  const started = Date.now()
  const result: LoopResult = { run, base: '', branch, passes: 0, green: false, costUsd: 0, ms: 0, log }

  const worktree = join(tmpdir(), `werk-loop-wt-${run}`)
  try {
    result.base = await snapshot(cwd, run)
    const add = await runGit(cwd, ['worktree', 'add', '-b', branch, worktree, result.base])
    if (add.code !== 0) throw new Error(`git worktree add failed: ${add.stderr.trim()}`)
    const install = await installDependencies(worktree)
    if (install) throw new Error(install)

    let lastFailure: CheckResult | undefined
    for (let pass = 1; pass <= opts.cap; pass++) {
      const passStart = Date.now()
      const prompt = freshPrompt({ ...opts, pass, base: result.base, lastFailure })
      const agent = await runHeadless(worktree, prompt, {
        timeoutMs: opts.passTimeoutMs,
        logPath: join(agentDir, `pass-${pass}.jsonl`),
        role: 'builder',
        instructions: true,
        ownTree: true,
      })
      await addAll(worktree)
      await runGit(worktree, ['commit', '--allow-empty', '--no-verify', '-m', `werk loop ${run}: pass ${pass}`])
      const commit = (await runGit(worktree, ['rev-parse', 'HEAD'])).stdout.trim()

      const checks: CheckResult[] = []
      for (const cmd of opts.checks) checks.push(await runCheck(worktree, cmd))
      const green = checks.every((c) => c.ok)
      lastFailure = checks.find((c) => !c.ok)

      const record: PassRecord = {
        run,
        pass,
        at: new Date(passStart).toISOString(),
        ms: Date.now() - passStart,
        costUsd: agent.costUsd,
        turns: agent.turns,
        agentError: agent.error,
        commit,
        checks: checks.map((c) => ({ cmd: c.cmd, ok: c.ok, code: c.code, ms: c.ms })),
        green,
      }
      appendFileSync(log, `${JSON.stringify(record)}\n`)
      result.passes = pass
      result.costUsd += record.costUsd ?? 0
      console.error(
        `  pass ${pass}: ${green ? 'green' : `red (${lastFailure?.cmd})`}, ${Math.round(record.ms / 1000)}s, $${(record.costUsd ?? 0).toFixed(2)}`,
      )
      if (green) {
        result.green = true
        break
      }
    }
  } catch (e) {
    result.error = e instanceof Error ? e.message : String(e)
  } finally {
    // The worktree goes, the branch stays: it is the record of what the passes did.
    reap([worktree])
    const removed = await runGit(cwd, ['worktree', 'remove', '--force', worktree])
    if (removed.code !== 0) {
      rmSync(worktree, { recursive: true, force: true })
      await runGit(cwd, ['worktree', 'prune'])
    }
  }
  result.ms = Date.now() - started
  return result
}

/**
 * The facts a failure record needs that cost a run or a read: the same check on the base
 * commit, and the tests red in other tickets' builds. See #build-failure-record.
 *
 * A base result cached per main-line commit misses a test that is red because of the machine's
 * load: taken on a quiet machine it is green, so the test looks new. So the base check runs
 * lazily, only when the candidate is red, and now, under the same load. One base result serves
 * every build on the same commit for a few minutes.
 */
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { installDependencies, runCheck } from './loop.ts'
import { runGit } from './prototype.ts'
import { reap } from './reap.ts'
import { recurringTests, redTestsIn } from './failure-record.ts'

/** How long one base result stands for another build on the same commit. */
const BASE_TTL_MS = 10 * 60 * 1000
const baseRuns = new Map<string, { at: number; red: Promise<string[] | undefined> }>()

/**
 * The red tests of `cmd` on `base`, run in a worktree of its own. Empty when the check is
 * green there. Undefined when the check could not judge the base (a timeout, a missing tool),
 * or names no test, so nothing can be compared.
 */
export function baseRedTests(
  repo: string,
  base: string,
  cmd: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<string[] | undefined> {
  const key = `${repo}\n${base}\n${cmd}`
  const hit = baseRuns.get(key)
  if (hit && Date.now() - hit.at < BASE_TTL_MS) return hit.red
  const red = runOnBase(repo, base, cmd, timeoutMs, signal)
  baseRuns.set(key, { at: Date.now(), red })
  return red
}

async function runOnBase(repo: string, base: string, cmd: string, timeoutMs: number, signal?: AbortSignal): Promise<string[] | undefined> {
  const tree = mkdtempSync(join(tmpdir(), 'werk-base-wt-'))
  try {
    const add = await runGit(repo, ['worktree', 'add', '--detach', tree, base])
    if (add.code !== 0) return undefined
    if (await installDependencies(tree, signal)) return undefined
    // #build-check-time-hard: this run judges no work of a builder, so on a busy machine it gets
    // more rounds: a kill here would mask nothing and fail the ticket for tests red on the base.
    const c = await runCheck(tree, cmd, timeoutMs, signal, {}, undefined, { extend: true })
    if (c.ok) return []
    if (c.infra) return undefined
    const red = redTestsIn(c.output ?? '')
    return red.length ? red : undefined
  } finally {
    // #build-folder-reap
    reap([tree])
    const removed = await runGit(repo, ['worktree', 'remove', '--force', tree])
    if (removed.code !== 0) {
      rmSync(tree, { recursive: true, force: true })
      await runGit(repo, ['worktree', 'prune'])
    }
  }
}

/** The recurrence log: one line per red check, with the tests it named. */
export const recurrencePath = (cwd: string) => join(cwd, '.werk', 'runs', 'red-tests.jsonl')

/** How far back a red test in another ticket's build counts as the same fault. */
export const RECURRENCE_WINDOW_MS = 60 * 60 * 1000

export function noteRedTests(cwd: string, ticket: string, tests: string[]): void {
  if (!tests.length) return
  const path = recurrencePath(cwd)
  mkdirSync(dirname(path), { recursive: true })
  appendFileSync(path, `${JSON.stringify({ at: new Date().toISOString(), ticket, tests })}\n`)
}

/** The tests red in other tickets' builds within the window. */
export function recurring(cwd: string, ticket: string, now = Date.now()): string[] {
  const path = recurrencePath(cwd)
  if (!existsSync(path)) return []
  const lines = readFileSync(path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .flatMap((l) => {
      try {
        return [JSON.parse(l)]
      } catch {
        return []
      }
    })
  return [...recurringTests(lines, ticket, now - RECURRENCE_WINDOW_MS)]
}

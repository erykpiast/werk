/**
 * Every test on the main line after a merge. See #build-full-suite-main.
 *
 * The checks before a merge run only the tests that the change affects (#pipe-affected-tests),
 * and the project's tool can miss the link between a change and a test. This run has no change
 * set, so every test runs. It runs in a detached tree of its own at the merged commit, and no
 * build waits for it.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { redTestsIn } from './failure-record.ts'
import { waitQuiet } from './load.ts'
import { CHECK_TIMEOUT_MS, installDependencies, runCheck, tail } from './loop.ts'
import type { CheckResult } from './loop.ts'
import { runGit } from './prototype.ts'
import { reap } from './reap.ts'

/** The last result of one check. `flaky`: it was red, then green on its rerun, and these are the
 *  tests of the first run that were red (#build-flaky-ticket). `file`: where its whole output
 *  is, when the check ran. */
export type FullResult = CheckResult & { flaky?: string[]; file?: string }

/** Run `checks` on `commit` of `repo` and return every check's last result, red ones included.
 *  Each check's output goes to a file in `dir`. Throws when it could not judge the line: no
 *  tree, or a stop. */
export async function fullRun(
  repo: string,
  commit: string,
  checks: string[],
  o: { dir: string; timeoutMs?: number; signal?: AbortSignal },
): Promise<FullResult[]> {
  const tree = mkdtempSync(join(tmpdir(), 'werk-main-wt-'))
  try {
    const add = await runGit(repo, ['worktree', 'add', '--detach', tree, commit])
    if (add.code !== 0) throw new Error(`git worktree add failed: ${tail(add.stderr)}`)
    mkdirSync(o.dir, { recursive: true })
    const install = await installDependencies(tree, o.signal)
    // A line that does not install runs no test: each check is red with that reason.
    if (install) return checks.map((cmd) => ({ cmd, ok: false, code: 1, ms: 0, tail: tail(install), output: install }))
    const results: FullResult[] = []
    for (const [i, cmd] of checks.entries()) {
      const run = async (name: string): Promise<FullResult> => {
        const c = await runCheck(tree, cmd, o.timeoutMs ?? CHECK_TIMEOUT_MS, o.signal)
        const file = join(o.dir, `${commit.slice(0, 8)}-${name}.txt`)
        writeFileSync(file, c.output ?? c.tail)
        o.signal?.throwIfAborted()
        return { ...c, file }
      }
      let c: FullResult = await run(`${i + 1}`)
      // #ms-fail-cause: a red check runs once more, on a quiet machine, before it counts. So does
      // one that werk killed at a limit (#build-check-time-hard): no builder waits for this run,
      // and load alone must not file a follow-up.
      if (!c.ok && (!c.infra || c.limit)) {
        await waitQuiet()
        const first = c
        c = await run(`${i + 1}-rerun`)
        // A kill at a limit is load or a hang, and names no flaky test.
        if (c.ok && !first.limit) c = { ...c, flaky: redTestsIn(first.output ?? '') }
      }
      results.push(c)
    }
    return results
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

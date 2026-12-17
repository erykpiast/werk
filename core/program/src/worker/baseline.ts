import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { baseFresh, redTests, showsExhaustion } from '@werk/build'
import type { Runner } from '@werk/runner-port'
import { type CheckRun, runCheck } from './checks.ts'
import type { Client } from './client.ts'
import type { PortRegistry } from './ports.ts'
import { removeWorktree, tipOf, worktreeDetached } from './repo.ts'

/** What a check did on the base commit: the main line's tip when the compare was asked for (#build-baseline). */
export interface BaseResult {
  commit: string
  check: string
  /** The check ended with an exit code that is not zero. */
  red: boolean
  /** The tests that were red there. */
  tests: string[]
  /** The base run could not run, or shows an exhausted machine, so it says nothing about the base. */
  unusable: boolean
}

export interface Baseline {
  /** The check on the base commit in a worktree of its own, now. One result serves every build on the same commit for ten minutes. */
  result(check: string): Promise<BaseResult>
}

interface Entry {
  at: number
  result: Promise<BaseResult>
}

/**
 * The base checks of a run. A result is kept by commit and check for ten minutes, so builds on the same commit share one run (#build-baseline).
 * A fresh run is written to the board as a main-line check, once for each commit and check (#build-main-red).
 */
export function createBaseline(input: {
  repo: string
  main: string
  runner: Runner
  ports: PortRegistry
  client: Client
  signal: AbortSignal
  now?: () => number
}): Baseline {
  const now = input.now ?? Date.now
  const cache = new Map<string, Entry>()

  async function run(commit: string, check: string): Promise<BaseResult> {
    const tree = mkdtempSync(join(tmpdir(), 'werk-base-'))
    const ports = input.ports.claim(`base check of ${check}`)
    let ran: CheckRun
    try {
      worktreeDetached(input.repo, tree, commit)
      ran = await runCheck(input.runner, tree, check, input.signal, ports)
    } finally {
      removeWorktree(input.repo, tree)
      ports.release()
    }
    const unusable = ran.couldNotRun || ran.aborted || showsExhaustion(ran.output)
    const result: BaseResult = { commit, check, red: ran.code !== 0, tests: redTests(ran.output), unusable }
    if (!unusable) await input.client.record({ type: 'board:main-checked', commit, check, red: result.red, seen: 'base' })
    return result
  }

  return {
    result(check) {
      const commit = tipOf(input.repo, input.main)
      const key = `${commit}\0${check}`
      const known = cache.get(key)
      if (known && baseFresh(known.at, now())) return known.result
      const entry: Entry = { at: now(), result: run(commit, check) }
      cache.set(key, entry)
      // A run that threw is not kept: the next ask runs it again.
      entry.result.catch(() => cache.delete(key))
      return entry.result
    },
  }
}

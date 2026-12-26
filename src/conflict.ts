/**
 * The resolve session of a pass (#build-conflict-agent): a small model settles a merge that git left
 * open, and the program judges the result before it commits it. The text is conflict-prompt.ts.
 *
 * The program takes a settled merge only when no path is unmerged, no conflicted file holds a
 * marker, the merged tree installs and the ticket's static checks are green. The session gets
 * what is wrong once. A merge it cannot settle goes back to the state git left, so the builder
 * gets the same conflict it would get with no session.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { hasMarkers, isManifest, leftOverText, resolvePrompt, resolveWhy, retryPrompt } from './conflict-prompt.ts'
import { addAll, type CheckResult } from './loop.ts'
import { runGit, type HeadlessResult } from './prototype.ts'

/** The tools of the resolve session: it reads and edits, stages, runs the checks and installs. */
export const RESOLVER_TOOLS = ['Read', 'Grep', 'Glob', 'Write', 'Edit', 'Bash(git:*)', 'Bash(make:*)', 'Bash(bun install:*)']

/** An earlier session to continue, and what it cost: the agent reports the cost of a continued
 *  session as the total of both. */
export type Resume = { id: string; costUsd: number }

/** What the pass record keeps of one resolve session (#ms-store). */
export type ResolveRecord = {
  files: string[]
  ok: boolean
  ms: number
  /** Why the merge was not settled. */
  why?: string
  /** The static checks of the last try. */
  checks?: Array<{ cmd: string; ok: boolean; code: number; ms: number }>
}

export async function resolveConflict(o: {
  /** The tree with the merge open. */
  worktree: string
  /** The commit that git was merging in. */
  tip: string
  /** The message of the merge commit. */
  message: string
  ticket: string
  title: string
  /** The files git left conflicted. */
  files: string[]
  /** The static checks of the ticket. */
  checks: string[]
  /** One headless session of the resolver. `resume` continues an earlier one. */
  session: (prompt: string, attempt: number, resume?: Resume) => Promise<HeadlessResult>
  check: (cmd: string, i: number, attempt: number) => Promise<CheckResult>
  install: () => Promise<string | undefined>
  signal?: AbortSignal
}): Promise<ResolveRecord> {
  const start = Date.now()
  const git = (...args: string[]) => runGit(o.worktree, args)
  const pre = (await git('rev-parse', 'HEAD')).stdout.trim()
  const messages = async (range: string) => (await git('log', '--format=%h %B', range)).stdout
  const ours = await messages(`${o.tip}..${pre}`)
  const theirs = await messages(`${pre}..${o.tip}`)
  // The session runs the checks, so it needs the dependencies. A failure shows in its checks.
  if (!o.files.some(isManifest)) await o.install()

  let checked: ResolveRecord['checks']
  /** What is wrong with the tree as the session left it. Empty when the merge can be committed. */
  const verify = async (attempt: number): Promise<string> => {
    const unmerged = (await git('diff', '--name-only', '--diff-filter=U')).stdout.split('\n').filter(Boolean)
    const markers = o.files.filter((f) => {
      const path = join(o.worktree, f)
      return !unmerged.includes(f) && existsSync(path) && hasMarkers(readFileSync(path, 'utf8'))
    })
    if (unmerged.length || markers.length) return leftOverText({ unmerged, markers })
    // Staged before the checks, so nothing a check writes goes into the merge commit.
    await addAll(o.worktree)
    const install = await o.install()
    if (install) return leftOverText({ install })
    const results: CheckResult[] = []
    for (const [i, cmd] of o.checks.entries()) results.push(await o.check(cmd, i, attempt))
    checked = results.map((c) => ({ cmd: c.cmd, ok: c.ok, code: c.code, ms: c.ms }))
    return leftOverText({ red: results.filter((c) => !c.ok) })
  }

  let problem = ''
  let answer: string | undefined
  let prompt = resolvePrompt({ ticket: o.ticket, title: o.title, files: o.files, ours, theirs, checks: o.checks })
  let resume: Resume | undefined
  for (let attempt = 1; attempt <= 2; attempt++) {
    const out = await o.session(prompt, attempt, resume)
    answer = out.result
    if (o.signal?.aborted || out.stopped || out.silent || out.timedOut || out.error) {
      problem = `the session did not finish: ${out.error ?? 'it was cancelled'}`
      break
    }
    problem = await verify(attempt)
    if (!problem || !out.sessionId) break
    resume = { id: out.sessionId, costUsd: out.costUsd ?? 0 }
    prompt = retryPrompt(problem)
  }

  if (!problem) {
    const open = (await git('rev-parse', '-q', '--verify', 'MERGE_HEAD')).code === 0
    if (open || (await git('diff', '--cached', '--quiet')).code !== 0) await git('commit', '--no-verify', '-m', o.message)
    if ((await git('merge-base', '--is-ancestor', o.tip, 'HEAD')).code !== 0) problem = 'the merge of the main line is not committed'
  }
  const record = { files: o.files, ms: Date.now() - start, ...(checked ? { checks: checked } : {}) }
  if (!problem) return { ...record, ok: true }
  // Back to the conflict as git left it: a half-settled file could hide a lost side.
  await git('reset', '-q', '--hard', pre)
  await git('clean', '-q', '-fd', '-e', 'node_modules')
  await git('merge', '--no-edit', '-m', o.message, o.tip)
  return { ...record, ok: false, why: resolveWhy(problem, answer) }
}

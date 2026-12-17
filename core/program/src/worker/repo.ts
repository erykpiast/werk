import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { mergeAddOnly } from '@werk/build'
import { gitEnv, runGit } from '../git-run.ts'

export interface GitResult {
  code: number
  out: string
  err: string
  /** The call failed under load on every try (#build-git-transient). */
  transient?: boolean
}

/** The settings of every git call of the worker: a name for the commits, and no signing, so a project's own settings cannot stop a commit. */
const IDENTITY = ['-c', 'user.name=werk', '-c', 'user.email=werk@localhost', '-c', 'commit.gpgsign=false']

/** A git call that failed under load on every try, or a read that failed for a reason that says nothing about the branch: it is a git failure, and the build is built again later (#build-git-transient, #build-watchdog). */
export class GitFailure extends Error {}

/** The repository has no main line: no build can start, so the run stops (#build-watchdog). */
export class NoMainLine extends Error {}

/** Runs git in a folder with none of the caller's git settings, so a repository variable cannot point it elsewhere. Every call goes through the one runner that tries a call again under load (#build-git-transient). */
export function gitIn(cwd: string, args: string[]): GitResult {
  const result = runGit(cwd, [...IDENTITY, ...args], undefined, gitEnv())
  return { code: result.code, out: new TextDecoder().decode(result.bytes).trim(), err: result.err, ...(result.transient ? { transient: true } : {}) }
}

/** The output of a git call as it is, with no trimming, for a form that NUL characters separate. */
export function gitRaw(cwd: string, args: string[]): string {
  return new TextDecoder().decode(runGit(cwd, [...IDENTITY, ...args], undefined, gitEnv()).bytes)
}

/** The run of a git call that must succeed. A failure says which call failed, and a failure under load is a git failure. */
export function gitMust(cwd: string, args: string[]): string {
  const result = gitIn(cwd, args)
  if (result.code === 0) return result.out
  const message = `git ${args.join(' ')} failed: ${result.err || result.out}`
  throw result.transient ? new GitFailure(message) : new Error(message)
}

/**
 * Whether a ref exists. The answer is a read of the repository: a call that failed for any other reason than a missing ref says nothing about the ref, so it is
 * a git failure and never a missing branch.
 */
function refExists(repo: string, ref: string): boolean {
  const result = gitIn(repo, ['rev-parse', '--verify', '--quiet', ref])
  if (result.code === 0) return true
  if (result.code === 1 && !result.err) return false
  throw new GitFailure(`git rev-parse ${ref} failed: ${result.err || `exit code ${result.code}`}`)
}

const MAIN_LINES = ['main', 'master']

/** The main line of a repository: the branch named main, or master (#build-target). A read that fails is a git failure, not a missing main line. */
export function mainLine(repo: string): string {
  const found = MAIN_LINES.find((name) => refExists(repo, `refs/heads/${name}`))
  if (!found) throw new NoMainLine(`${repo} has no main line with a commit: it needs a branch named main or master that holds one`)
  return found
}

export const tipOf = (repo: string, ref: string): string => gitMust(repo, ['rev-parse', '--verify', `${ref}^{commit}`])
export const branchExists = (repo: string, branch: string): boolean => refExists(repo, `refs/heads/${branch}`)
/** Whether `ancestor` is part of the history of `ref`. A call that fails is a git failure, never a no. */
export function isAncestor(repo: string, ancestor: string, ref: string): boolean {
  const result = gitIn(repo, ['merge-base', '--is-ancestor', ancestor, ref])
  if (result.code === 0) return true
  if (result.code === 1 && !result.err) return false
  throw new GitFailure(`git merge-base --is-ancestor failed: ${result.err || `exit code ${result.code}`}`)
}
/** The branch that the repository's own checkout is on, or an empty string when it is detached. */
export const checkedOut = (repo: string): string => gitIn(repo, ['symbolic-ref', '--short', '--quiet', 'HEAD']).out

/** Removes every other worktree that holds the branch, such as the one a dead build left. What it did not commit is lost (#build-died). */
export function freeBranch(repo: string, branch: string): void {
  let path: string | undefined
  for (const line of gitMust(repo, ['worktree', 'list', '--porcelain']).split('\n')) {
    if (line.startsWith('worktree ')) path = line.slice('worktree '.length)
    else if (line === `branch refs/heads/${branch}` && path !== undefined && path !== repo) removeWorktree(repo, path)
  }
}

/** A worktree on an existing branch. */
export const worktreeOnBranch = (repo: string, path: string, branch: string): void => void gitMust(repo, ['worktree', 'add', path, branch])
/** A worktree on a branch that starts at `from`, made new or moved there. */
export const worktreeFrom = (repo: string, path: string, branch: string, from: string): void =>
  void gitMust(repo, ['worktree', 'add', '-B', branch, path, from])
/** A worktree with no branch, for a merge that no branch keeps. */
export const worktreeDetached = (repo: string, path: string, from: string): void => void gitMust(repo, ['worktree', 'add', '--detach', path, from])

/** Removes a worktree and its folder. The branch stays. */
export function removeWorktree(repo: string, path: string): void {
  gitIn(repo, ['worktree', 'remove', '--force', path])
  rmSync(path, { recursive: true, force: true })
  gitIn(repo, ['worktree', 'prune'])
}

/** Commits what is in the folder, as the message says. A merge that is still open is committed even when it changed nothing. Returns whether a commit was made. */
export function commitAll(cwd: string, message: string): boolean {
  gitMust(cwd, ['add', '-A'])
  const merging = gitIn(cwd, ['rev-parse', '--verify', '--quiet', 'MERGE_HEAD']).code === 0
  if (!merging && gitIn(cwd, ['diff', '--cached', '--quiet']).code === 0) return false
  gitMust(cwd, ['commit', '--no-verify', '--allow-empty', '-m', message])
  return true
}

export type MergeResult = { clean: true } | { clean: false; files: string[]; output: string }

/** The content of one side of a conflicted file, as it is, or undefined when that side has none. Stage 1 is the common base, 2 the branch, 3 the merged ref. */
function stageOf(cwd: string, stage: number, file: string): string | undefined {
  const result = runGit(cwd, ['show', `:${stage}:${file}`])
  if (result.code !== 0) return undefined
  return result.bytes.includes(0) ? undefined : new TextDecoder().decode(result.bytes)
}

/** Merges each conflicted file in which both sides only added lines to the base, by keeping both sides' lines (#build-conflict-add-only). Returns the files that stay conflicted. */
function resolveAddOnly(cwd: string, files: string[]): string[] {
  return files.filter((file) => {
    const [base, ours, theirs] = [1, 2, 3].map((stage) => stageOf(cwd, stage, file))
    if (base === undefined || ours === undefined || theirs === undefined) return true
    const merged = mergeAddOnly(base, ours, theirs)
    if (merged === undefined) return true
    writeFileSync(join(cwd, file), merged)
    return gitIn(cwd, ['add', '--', file]).code !== 0
  })
}

/**
 * Merges a ref into the folder's branch with a merge commit. A file where both sides only added lines is merged by keeping both. Any other conflict leaves the
 * merge open and names its files.
 */
export function mergeIn(cwd: string, ref: string, message: string): MergeResult {
  const result = gitIn(cwd, ['merge', '--no-ff', '-m', message, ref])
  if (result.code === 0) return { clean: true }
  const files = gitIn(cwd, ['diff', '--name-only', '--diff-filter=U'])
    .out.split('\n')
    .filter((name) => name !== '')
  if (files.length === 0) throw new Error(`git merge ${ref} failed: ${result.err || result.out}`)
  const left = resolveAddOnly(cwd, files)
  if (left.length === 0) {
    gitMust(cwd, ['commit', '--no-verify', '-m', message])
    return { clean: true }
  }
  return { clean: false, files: left, output: [result.out, result.err].filter(Boolean).join('\n') }
}

export const abortMerge = (cwd: string): void => void gitIn(cwd, ['merge', '--abort'])

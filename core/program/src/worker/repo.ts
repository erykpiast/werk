import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { mergeAddOnly } from '@werk/build'

export interface GitResult {
  code: number
  out: string
  err: string
}

/** The settings of every git call of the worker: a name for the commits, and no signing, so a project's own settings cannot stop a commit. */
const IDENTITY = ['-c', 'user.name=werk', '-c', 'user.email=werk@localhost', '-c', 'commit.gpgsign=false']

/** Runs git in a folder with none of the caller's git settings, so a repository variable cannot point it elsewhere. */
export function gitIn(cwd: string, args: string[]): GitResult {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name, value]) => !name.startsWith('GIT_') && value !== undefined)) as Record<
    string,
    string
  >
  const result = Bun.spawnSync(['git', ...IDENTITY, ...args], { cwd, env, stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' })
  return { code: result.exitCode, out: result.stdout.toString().trim(), err: result.stderr.toString().trim() }
}

/** The output of a git call as it is, with no trimming, for a form that NUL characters separate. */
export function gitRaw(cwd: string, args: string[]): string {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name, value]) => !name.startsWith('GIT_') && value !== undefined)) as Record<
    string,
    string
  >
  return Bun.spawnSync(['git', ...IDENTITY, ...args], { cwd, env, stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' }).stdout.toString()
}

/** The run of a git call that must succeed. A failure says which call failed. */
export function gitMust(cwd: string, args: string[]): string {
  const result = gitIn(cwd, args)
  if (result.code !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.err || result.out}`)
  return result.out
}

const MAIN_LINES = ['main', 'master']

/** The main line of a repository: the branch named main, or master (#build-target). */
export function mainLine(repo: string): string {
  const found = MAIN_LINES.find((name) => gitIn(repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`]).code === 0)
  if (!found) throw new Error(`${repo} has no main line with a commit: it needs a branch named main or master that holds one`)
  return found
}

export const tipOf = (repo: string, ref: string): string => gitMust(repo, ['rev-parse', '--verify', `${ref}^{commit}`])
export const branchExists = (repo: string, branch: string): boolean =>
  gitIn(repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).code === 0
/** Whether `ancestor` is part of the history of `ref`. */
export const isAncestor = (repo: string, ancestor: string, ref: string): boolean =>
  gitIn(repo, ['merge-base', '--is-ancestor', ancestor, ref]).code === 0
/** The branch that the repository's own checkout is on, or an empty string when it is detached. */
export const checkedOut = (repo: string): string => gitIn(repo, ['symbolic-ref', '--short', '--quiet', 'HEAD']).out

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
  const result = Bun.spawnSync(['git', 'show', `:${stage}:${file}`], { cwd, stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' })
  if (result.exitCode !== 0) return undefined
  const buffer = result.stdout
  return buffer.includes(0) ? undefined : buffer.toString()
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

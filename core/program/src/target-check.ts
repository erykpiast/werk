import { realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { mapPaths } from './mapfolder.ts'

const MAIN_LINES = ['main', 'master']

/** Runs git in a folder with none of the caller's git settings, so a repository variable cannot point it elsewhere. */
function git(cwd: string, args: string[]): { ok: boolean; out: string } {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')))
  const result = Bun.spawnSync(['git', ...args], { cwd, env: env as Record<string, string>, stdout: 'pipe', stderr: 'ignore', stdin: 'ignore' })
  return { ok: result.exitCode === 0, out: result.stdout.toString().trim() }
}

const inside = (outer: string, inner: string) => {
  const path = relative(outer, inner)
  return path === '' || (!path.startsWith('..') && !isAbsolute(path))
}

/**
 * Why a path cannot be the target of the project whose map is at `root`, or undefined when it can (#build-target).
 * A path is accepted when it is a folder outside werk's store, the top folder of a git repository, and the repository has a main line.
 */
export function targetRefusal(root: string, path: string): string | undefined {
  const target = resolve(path)
  let real: string
  try {
    if (!statSync(target).isDirectory()) return `${target} is not a folder`
    real = realpathSync(target)
  } catch {
    return `${target} is not a folder`
  }

  const store = join(realpathSync(root), mapPaths('.').folder)
  if (inside(store, real) || inside(real, store)) return `${target} overlaps werk's store (${store})`

  const top = git(real, ['rev-parse', '--show-toplevel'])
  if (!top.ok) return `${target} is not in a git repository`
  if (realpathSync(top.out) !== real) return `${target} is a folder inside the git repository at ${top.out}: give its top folder`

  const hasMainLine = MAIN_LINES.some((name) => git(real, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`]).ok)
  if (hasMainLine) return undefined
  // A repository with no commit yet has no branch to find: its main line is the name that HEAD holds.
  const noCommit = !git(real, ['rev-parse', '--verify', '--quiet', 'HEAD']).ok
  const head = noCommit ? git(real, ['symbolic-ref', '--short', 'HEAD']) : undefined
  if (head?.ok && MAIN_LINES.includes(head.out)) return undefined
  return `${target} has no main line: it needs a branch named main or master`
}

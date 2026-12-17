import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { MapPaths } from './mapfolder.ts'
import { git, gitRun } from './git.ts'

export interface CodeStamp {
  commit: string
  /** A hash of the uncommitted changes of the pipeline code. Set only when there are some. */
  changes?: string
}

/** Never part of the pipeline code: the installed packages, which may be a link that a repository's ignore rule for a folder misses. */
const NOT_CODE = new Set(['node_modules'])

/** The uncommitted changes of a repository as one patch: edits of tracked files, then each new file. Empty when the tree is clean. */
function changesPatch(top: string): string {
  const parts = [gitRun(top, ['diff', 'HEAD', '--binary']).text]
  const fresh = gitRun(top, ['ls-files', '--others', '--exclude-standard', '-z']).text.split('\0')
  for (const file of fresh.filter((name) => name !== '' && !NOT_CODE.has(name.split('/')[0] as string))) {
    // `diff --no-index` exits 1 when the files differ, which a new file always does.
    parts.push(gitRun(top, ['diff', '--no-index', '--binary', '--', '/dev/null', file]).text)
  }
  return parts.join('')
}

/**
 * Records which pipeline code runs: the commit of werk's own repository and, when its code has uncommitted changes, a hash of them.
 * The changes are kept as a patch under that hash in the patch folder, so the version can be rebuilt (#pipe-stamp).
 * A tree with changes is recorded, not refused. Throws only when the folder is no repository with a commit.
 */
export function stampCode(repo: string, paths: MapPaths): CodeStamp {
  const top = git(repo, ['rev-parse', '--show-toplevel'])
  const head = git(repo, ['rev-parse', 'HEAD'])
  if (!top.ok || !head.ok) throw new Error(`the pipeline code at ${repo} is not in a git repository with a commit`)
  const patch = changesPatch(top.out)
  if (patch === '') return { commit: head.out }
  const hash = new Bun.CryptoHasher('sha256').update(patch).digest('hex').slice(0, 16)
  mkdirSync(paths.patches, { recursive: true })
  writeFileSync(join(paths.patches, `${hash}.patch`), patch)
  return { commit: head.out, changes: hash }
}

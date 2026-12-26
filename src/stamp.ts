/**
 * The pipeline stamp: which pipeline code ran a run or a build. See #pipe-stamp.
 *
 * Runs 2 to 5 changed the pipeline mid-run with no record of which code ran which pass, so no
 * fix could be measured. Every run and every build now records the commit of werk's own
 * repository and, when its pipeline code has uncommitted changes, a hash of those changes. The
 * changes themselves are kept beside the board as a patch named by that hash, so a stamp can
 * always be turned back into the exact code.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { runGit } from './prototype.ts'

/** The paths of werk's repository that make up the pipeline: the code, the prompts and the
 *  agent definitions. The map and the board are data, not pipeline. */
export const PIPELINE_PATHS = ['src', 'prompts', '.claude/agents', 'bin']

export type Stamp = { commit: string; dirty?: string }

/** werk's own repository: the folder above src/. */
export const WERK_ROOT = dirname(dirname(new URL(import.meta.url).pathname))

/** The stamp of the pipeline code in `root`, with its uncommitted changes saved as a patch in
 *  `patchDir`. Undefined when `root` is not a git checkout. */
export async function pipelineStamp(root: string = WERK_ROOT, patchDir?: string): Promise<Stamp | undefined> {
  const head = await runGit(root, ['rev-parse', 'HEAD'])
  if (head.code !== 0) return undefined
  const commit = head.stdout.trim()
  const diff = await runGit(root, ['diff', 'HEAD', '--', ...PIPELINE_PATHS])
  const untracked = (await runGit(root, ['ls-files', '--others', '--exclude-standard', '--', ...PIPELINE_PATHS])).stdout
    .split('\n')
    .filter(Boolean)
  // An untracked file joins the patch as a whole-file diff, so the patch rebuilds it too.
  const added = await Promise.all(untracked.map(async (f) => (await runGit(root, ['diff', '--no-index', '--', '/dev/null', f])).stdout))
  const patch = [diff.stdout, ...added].join('')
  if (!patch.trim()) return { commit }
  const dirty = createHash('sha256').update(patch).digest('hex').slice(0, 12)
  if (patchDir) {
    mkdirSync(patchDir, { recursive: true })
    const file = join(patchDir, `${commit.slice(0, 12)}-${dirty}.patch`)
    if (!existsSync(file)) writeFileSync(file, patch)
  }
  return { commit, dirty }
}

/** A stamp in one word, for a report: the short commit, and the change hash after a plus. */
export const stampLabel = (s: Stamp | undefined) => (s ? `${s.commit.slice(0, 8)}${s.dirty ? `+${s.dirty}` : ''}` : 'unstamped')

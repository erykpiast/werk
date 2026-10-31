/**
 * A merge conflict where both sides only added lines is resolved in code, by keeping both
 * sides' lines. See #build-conflict-add-only.
 *
 * Registry files — a list of pure files, a list of routes — grow by one line per ticket. Two
 * tickets that each add a line at the end clash in git, though neither change contradicts the
 * other. Run 5 rebuilt tickets for 31 such clashes. A clash where a side deleted or changed a
 * line of the common base is a real conflict, and stays one.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runGit } from './prototype.ts'

/** Every line of `base` is still in `side`, in the same order: `side` only added lines. */
export function onlyAdds(base: string, side: string): boolean {
  const b = lines(base)
  const s = lines(side)
  let i = 0
  for (const l of s) if (i < b.length && l === b[i]) i++
  return i === b.length
}

const lines = (t: string) => (t === '' ? [] : (t.endsWith('\n') ? t.slice(0, -1) : t).split('\n'))

/** One stage of a conflicted path: 1 the common base, 2 ours, 3 theirs. Empty when the stage is
 *  missing, as for a file both sides added. */
async function stage(tree: string, n: 1 | 2 | 3, path: string): Promise<string | undefined> {
  const r = await runGit(tree, ['show', `:${n}:${path}`])
  if (r.code === 0) return r.stdout
  return n === 1 ? '' : undefined
}

/**
 * Resolve each conflicted path of the merge open in `tree` whose two sides only added lines.
 * Returns the paths it resolved and staged, and the paths still conflicted. It commits nothing.
 */
export async function resolveAddOnly(tree: string): Promise<{ resolved: string[]; left: string[] }> {
  const conflicted = (await runGit(tree, ['diff', '--name-only', '--diff-filter=U'])).stdout.split('\n').filter(Boolean)
  const resolved: string[] = []
  const left: string[] = []
  const scratch = mkdtempSync(join(tmpdir(), 'werk-union-'))
  try {
    for (const path of conflicted) {
      const [base, ours, theirs] = await Promise.all([stage(tree, 1, path), stage(tree, 2, path), stage(tree, 3, path)])
      if (base === undefined || ours === undefined || theirs === undefined || !onlyAdds(base, ours) || !onlyAdds(base, theirs)) {
        left.push(path)
        continue
      }
      const [o, b, t] = ['ours', 'base', 'theirs'].map((n) => join(scratch, n))
      writeFileSync(o, ours)
      writeFileSync(b, base)
      writeFileSync(t, theirs)
      const merged = await runGit(tree, ['merge-file', '-p', '--union', o, b, t])
      // --union leaves no conflict, so any exit code but 0 is git's own error.
      if (merged.code !== 0) {
        left.push(path)
        continue
      }
      writeFileSync(join(tree, path), merged.stdout)
      await runGit(tree, ['add', '--', path])
      resolved.push(path)
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
  return { resolved, left }
}

/** Finish a merge left open in `tree` when every conflict only added lines. True when the
 *  merge is now committed; false leaves the merge open as it was. */
export async function commitIfAddOnly(tree: string): Promise<boolean> {
  const { resolved, left } = await resolveAddOnly(tree)
  if (left.length || !resolved.length) return false
  const commit = await runGit(tree, ['commit', '--no-edit', '--no-verify'])
  return commit.code === 0
}

/**
 * A merge conflict where both sides only added lines is resolved in code, by keeping both
 * sides' lines. See #build-conflict-add-only.
 *
 * Registry files — a list of pure files, a list of routes — grow by one line per ticket. Two
 * tickets that each add a line at the end clash in git, though neither change contradicts the
 * other. Run 5 rebuilt tickets for 31 such clashes. A clash where a side deleted or changed a
 * line of the common base is a real conflict, and stays one.
 */
import { writeFileSync } from 'node:fs'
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

/** The lines `side` added, by place: entry i holds the lines added before base line i, and the
 *  last entry the lines added after the last base line. Each base line matches as `onlyAdds`
 *  matches it. */
function insertions(base: string[], side: string[]): string[][] {
  const out: string[][] = Array.from({ length: base.length + 1 }, () => [])
  let i = 0
  for (const l of side) {
    if (i < base.length && l === base[i]) i++
    else out[i].push(l)
  }
  return out
}

/**
 * The base with the lines both sides added: at each place, ours, then theirs. A place where both
 * sides added the same lines keeps them once. Every line a side added is kept: git's own union
 * keeps a line both sides' additions share only once, so two tests appended to one file lose a
 * closing line between them.
 */
export function unionOfAdds(base: string, ours: string, theirs: string): string {
  const b = lines(base)
  const o = insertions(b, lines(ours))
  const t = insertions(b, lines(theirs))
  const out: string[] = []
  for (let i = 0; i <= b.length; i++) {
    out.push(...o[i])
    if (o[i].join('\n') !== t[i].join('\n')) out.push(...t[i])
    if (i < b.length) out.push(b[i])
  }
  return out.length && [base, ours, theirs].some((s) => s.endsWith('\n')) ? `${out.join('\n')}\n` : out.join('\n')
}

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
  for (const path of conflicted) {
    const [base, ours, theirs] = await Promise.all([stage(tree, 1, path), stage(tree, 2, path), stage(tree, 3, path)])
    if (base === undefined || ours === undefined || theirs === undefined || !onlyAdds(base, ours) || !onlyAdds(base, theirs)) {
      left.push(path)
      continue
    }
    writeFileSync(join(tree, path), unionOfAdds(base, ours, theirs))
    await runGit(tree, ['add', '--', path])
    resolved.push(path)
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

// The pure half of the ratchet (ratchet.ts): read what the tools report, and compare it with
// the baseline. A baseline only shrinks, so a debt the code already has never grows.

/** A count of findings per file. A file with none has no entry. */
export type Counts = Record<string, number>

export function countByFile(files: string[]): Counts {
  const out: Counts = {}
  for (const file of [...files].sort()) out[file] = (out[file] ?? 0) + 1
  return out
}

/** The file of each error line of `tsc --pretty false`. The indented lines under an error are
 *  its explanation, not an error of their own. */
export function tscErrorFiles(output: string): string[] {
  return [...output.matchAll(/^([^\s(][^(\n]*)\(\d+,\d+\): error TS\d+:/gm)].map((m) => m[1]!)
}

export type Change = { file: string; was: number; now: number }

/** The files whose count grew, and those whose count fell. */
export function compare(base: Counts, now: Counts): { grown: Change[]; shrunk: Change[] } {
  const changes = [...new Set([...Object.keys(base), ...Object.keys(now)])]
    .sort()
    .map((file) => ({ file, was: base[file] ?? 0, now: now[file] ?? 0 }))
  return { grown: changes.filter((c) => c.now > c.was), shrunk: changes.filter((c) => c.now < c.was) }
}

/** The baseline after a fall: each count is the lower of the two, so an update never raises one. */
export function lowered(base: Counts, now: Counts): Counts {
  const out: Counts = {}
  for (const file of Object.keys(base).sort()) {
    const n = Math.min(base[file]!, now[file] ?? 0)
    if (n > 0) out[file] = n
  }
  return out
}

export const total = (c: Counts) => Object.values(c).reduce((n, x) => n + x, 0)

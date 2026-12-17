const linesOf = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? []

/** The lines that one side added before each base line, and after the last one. Undefined when a side dropped, changed or reordered a base line. */
function addedLines(base: string[], side: string[]): string[][] | undefined {
  const gaps: string[][] = Array.from({ length: base.length + 1 }, () => [])
  let next = 0
  for (const line of side) {
    if (next < base.length && line === base[next]) next++
    else (gaps[next] as string[]).push(line)
  }
  return next === base.length ? gaps : undefined
}

/**
 * Merges the two sides of a conflicted file against their common base, when each side kept every base line in order and only added lines: the result keeps
 * the lines both sides added (#build-conflict-add-only). Where both sides added the same lines in one place, they are kept once.
 * Returns undefined when a side changed or removed a base line: the file stays a conflict.
 */
export function mergeAddOnly(base: string, ours: string, theirs: string): string | undefined {
  const baseLines = linesOf(base)
  const mine = addedLines(baseLines, linesOf(ours))
  const other = addedLines(baseLines, linesOf(theirs))
  if (!mine || !other) return undefined
  const merged: string[] = []
  for (let k = 0; k <= baseLines.length; k++) {
    const here = mine[k] as string[]
    const there = other[k] as string[]
    merged.push(...here)
    if (here.length !== there.length || here.some((line, i) => line !== there[i])) merged.push(...there)
    if (k < baseLines.length) merged.push(baseLines[k] as string)
  }
  // A line with no newline in the middle of the result would join with the line after it.
  return merged.map((line, i) => (i < merged.length - 1 && !line.endsWith('\n') ? `${line}\n` : line)).join('')
}

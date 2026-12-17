import type { OpRow } from './ops.ts'

const tokens = (text: string) => text.match(/\s+|\S+/g) ?? []

type Part = { kind: 'same' | 'del' | 'add'; text: string }

/** The words that the first text has and the second lacks, and the reverse, as a longest-common-subsequence walk over words and spaces. */
function walk(a: string[], b: string[]): Part[] {
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  const at = (i: number, j: number) => table[i]?.[j] ?? 0
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const row = table[i]
      if (row) row[j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
    }
  }
  const out: Part[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    const [left, right] = [a[i] ?? '', b[j] ?? '']
    if (i < a.length && j < b.length && left === right) {
      out.push({ kind: 'same', text: left })
      i++
      j++
    } else if (j < b.length && (i === a.length || at(i, j + 1) >= at(i + 1, j))) {
      out.push({ kind: 'add', text: right })
      j++
    } else {
      out.push({ kind: 'del', text: left })
      i++
    }
  }
  return out
}

/** One inline diff of two texts: removed words in [- -], added words in {+ +}, the rest as it is. */
export function inlineDiff(before: string, after: string): string {
  if (before === after) return after
  if (before === '') return `{+${after}+}`
  if (after === '') return `[-${before}-]`
  let out = ''
  let del = ''
  let add = ''
  const flush = () => {
    if (del !== '') out += `[-${del}-]`
    if (add !== '') out += `{+${add}+}`
    del = add = ''
  }
  for (const part of walk(tokens(before), tokens(after))) {
    if (part.kind === 'del') del += part.text
    else if (part.kind === 'add') add += part.text
    else if (/^\s+$/.test(part.text) && (del !== '' || add !== '')) {
      // A space between two changed runs belongs to both runs, so the marks stay one span.
      del += del !== '' ? part.text : ''
      add += add !== '' ? part.text : ''
    } else {
      flush()
      out += part.text
    }
  }
  flush()
  return out
}

/** The body diff, block by block, with a blank line between blocks. */
export function bodyDiff(rows: readonly OpRow[]): string {
  return rows
    .map((row) =>
      row.kind === 'kept'
        ? row.text
        : row.kind === 'removed'
          ? `[-${row.old}-]`
          : row.kind === 'added'
            ? `{+${row.new}+}`
            : inlineDiff(row.old, row.new),
    )
    .join('\n\n')
}

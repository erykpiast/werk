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

/** One run of a marked text: kept as it is, removed, or added. */
export type Seg = { kind: 'same' | 'del' | 'add'; text: string }

const wordsIn = (text: string) => tokens(text).filter((token) => !/^\s+$/.test(token))

/**
 * The marked runs of two texts. Only the changed words are marked, and the space between two changed runs sits inside both.
 * With `rewrite`, a text that shares less than half of its words with the other shows as the whole old text struck, then the new text,
 * because the few shared words are chance and would split one rewrite into fragments (#align-diff-look).
 */
export function diffSegments(before: string, after: string, options: { rewrite?: boolean } = {}): Seg[] {
  if (before === after) return after === '' ? [] : [{ kind: 'same', text: after }]
  if (before === '') return [{ kind: 'add', text: after }]
  if (after === '') return [{ kind: 'del', text: before }]
  const parts = walk(tokens(before), tokens(after))
  if (options.rewrite) {
    const shared = parts.filter((part) => part.kind === 'same' && !/^\s+$/.test(part.text)).length
    if (shared * 2 < Math.max(wordsIn(before).length, wordsIn(after).length))
      return [
        { kind: 'del', text: before },
        { kind: 'add', text: after },
      ]
  }
  const out: Seg[] = []
  let del = ''
  let add = ''
  const flush = () => {
    if (del !== '') out.push({ kind: 'del', text: del })
    if (add !== '') out.push({ kind: 'add', text: add })
    del = add = ''
  }
  for (const part of parts) {
    if (part.kind === 'del') del += part.text
    else if (part.kind === 'add') add += part.text
    else if (/^\s+$/.test(part.text) && (del !== '' || add !== '')) {
      // A space between two changed runs belongs to both runs, so the marks stay one span.
      del += del !== '' ? part.text : ''
      add += add !== '' ? part.text : ''
    } else {
      flush()
      const last = out.at(-1)
      if (last?.kind === 'same') last.text += part.text
      else out.push({ kind: 'same', text: part.text })
    }
  }
  flush()
  return out
}

/** One inline diff of two texts: removed words in [- -], added words in {+ +}, the rest as it is. */
export function inlineDiff(before: string, after: string): string {
  return diffSegments(before, after)
    .map((seg) => (seg.kind === 'del' ? `[-${seg.text}-]` : seg.kind === 'add' ? `{+${seg.text}+}` : seg.text))
    .join('')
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

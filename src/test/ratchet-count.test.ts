// ratchet-count.ts — what the ratchet reads from the tools and how it compares with the
// baseline. Quiet when wrong: a new error that is not counted looks like a clean run.
import { describe, expect, test } from 'bun:test'
import { compare, countByFile, lowered, total, tscErrorFiles } from './ratchet-count.ts'

describe('tscErrorFiles', () => {
  test('one entry per error line, and none for the lines that explain it', () => {
    const out = [
      'src/a.ts(1,2): error TS2532: Object is possibly undefined.',
      "  Type 'x' is not assignable to type 'y'(3,4).",
      "web/b c.js(10,1): error TS2322: Type 'undefined' is not assignable.",
      'src/a.ts(9,9): error TS18048: x is possibly undefined.',
      'Found 3 errors.',
    ].join('\n')
    expect(tscErrorFiles(out)).toEqual(['src/a.ts', 'web/b c.js', 'src/a.ts'])
    expect(countByFile(tscErrorFiles(out))).toEqual({ 'src/a.ts': 2, 'web/b c.js': 1 })
  })
})

describe('compare', () => {
  test('a count that rose and a new file both grew; a count that fell and a file now clean both shrank', () => {
    const { grown, shrunk } = compare({ a: 2, b: 2, c: 1, d: 1 }, { a: 3, b: 1, d: 1, e: 1 })
    expect(grown).toEqual([
      { file: 'a', was: 2, now: 3 },
      { file: 'e', was: 0, now: 1 },
    ])
    expect(shrunk).toEqual([
      { file: 'b', was: 2, now: 1 },
      { file: 'c', was: 1, now: 0 },
    ])
  })

  test('one file that rose is not paid for by another that fell', () => {
    expect(compare({ a: 1, b: 5 }, { a: 2 }).grown).toHaveLength(1)
  })
})

describe('lowered', () => {
  test('keeps the lower count, drops a clean file, and never raises or adds', () => {
    expect(lowered({ a: 2, b: 2, c: 1 }, { a: 3, b: 1, e: 4 })).toEqual({ a: 2, b: 1 })
  })
})

describe('total', () => {
  test('adds the counts', () => {
    expect(total({ a: 2, b: 3 })).toBe(5)
    expect(total({})).toBe(0)
  })
})

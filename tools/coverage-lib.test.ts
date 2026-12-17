import { expect, test } from 'bun:test'
import { findFile, ownTestFor, parseLcov, parsePureList, passes, report, resultFor } from './coverage-lib.ts'

test('the list is a set: comments and blanks are dropped, a repeat counts once, the order is fixed', () => {
  expect(parsePureList('# header\n\nb.ts\n  a.ts  \nb.ts\n')).toEqual(['a.ts', 'b.ts'])
  expect(parsePureList('')).toEqual([])
})

test('the own test of a file has the same folder and base name with the test suffix', () => {
  expect(ownTestFor('core/map/logic/src/fold.ts')).toBe('core/map/logic/src/fold.test.ts')
  expect(ownTestFor('client/src/ui/home.tsx')).toBe('client/src/ui/home.test.tsx')
})

test('an lcov report gives found and hit lines for each file', () => {
  const report = parseLcov('TN:\nSF:a/x.ts\nDA:1,1\nLF:10\nLH:9\nend_of_record\nTN:\nSF:a/y.ts\nLF:0\nLH:0\nend_of_record\n')
  expect([...report]).toEqual([
    ['a/x.ts', { found: 10, hit: 9 }],
    ['a/y.ts', { found: 0, hit: 0 }],
  ])
  expect(parseLcov('').size).toBe(0)
  expect(parseLcov('LF:3\nend_of_record\n').size).toBe(0)
})

test('a file is found in a report by its path from the root or by an absolute path', () => {
  const rep = new Map([['pkg/src/a.ts', { found: 1, hit: 1 }]])
  expect(findFile(rep, 'pkg/src/a.ts')).toBeDefined()
  expect(findFile(rep, 'other/src/a.ts')).toBeUndefined()
  expect(findFile(new Map([['/abs/root/pkg/src/a.ts', { found: 1, hit: 1 }]]), 'pkg/src/a.ts')).toBeDefined()
  expect(findFile(new Map([['a.ts', { found: 1, hit: 1 }]]), 'pkg/a.ts')).toBeUndefined()
})

test('a file with no own test file counts as 0% and the result names the missing test file', () => {
  const result = resultFor('pkg/a.ts', { found: 10, hit: 10 }, false)
  expect(result).toEqual({ file: 'pkg/a.ts', percent: 0, note: 'no own test file: pkg/a.test.ts' })
  expect(passes(result)).toBe(false)
})

test('a file with no entry in the report counts as 0%', () => {
  const result = resultFor('pkg/a.ts', undefined, true)
  expect(result.percent).toBe(0)
  expect(passes(result)).toBe(false)
})

test('a file with no executable lines passes, and the others pass from 90% of their lines', () => {
  expect(passes(resultFor('a.ts', { found: 0, hit: 0 }, true))).toBe(true)
  expect(passes(resultFor('a.ts', { found: 10, hit: 9 }, true))).toBe(true)
  expect(passes(resultFor('a.ts', { found: 100, hit: 89 }, true))).toBe(false)
  expect(passes({ file: 'a.ts', percent: 50 }, 50)).toBe(true)
})

test('the report has one line per file and fails when any file is under the threshold', () => {
  const good = report([resultFor('a.ts', { found: 10, hit: 10 }, true), resultFor('t.ts', { found: 0, hit: 0 }, true)])
  expect(good.ok).toBe(true)
  expect(good.lines).toEqual(['PASS    100.0%  a.ts', 'PASS  no lines  t.ts'])
  const bad = report([
    resultFor('a.ts', { found: 10, hit: 10 }, true),
    resultFor('b.ts', { found: 10, hit: 1 }, true),
    resultFor('c.ts', undefined, false),
  ])
  expect(bad.ok).toBe(false)
  expect(bad.lines).toHaveLength(3)
  expect(bad.lines[1]).toContain('FAIL')
  expect(bad.lines[2]).toContain('no own test file: c.test.ts')
})

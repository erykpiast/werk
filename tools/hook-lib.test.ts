import { expect, test } from 'bun:test'
import { changedFiles, failureReason, isSourceFile, parsePorcelain, stepsFrom } from './hook-lib.ts'

test('a source file is code or JSON outside node_modules', () => {
  for (const path of ['a.ts', 'core/x.tsx', 'b.mjs', 'biome.jsonc', 'package.json']) expect(isSourceFile(path), path).toBe(true)
  for (const path of ['README.md', 'Makefile', 'node_modules/p/a.ts', 'a/node_modules/b.js']) expect(isSourceFile(path), path).toBe(false)
})

test('the paths of a porcelain listing are read, and a rename gives its new path only', () => {
  expect(parsePorcelain(' M a.ts\0?? b/c.ts\0R  new.ts\0old.ts\0A  d.json\0')).toEqual(['a.ts', 'b/c.ts', 'new.ts', 'd.json'])
  expect(parsePorcelain('')).toEqual([])
})

test('only a source file whose content is new or differs from the snapshot counts as changed', () => {
  const now = { 'b.ts': '2', 'a.ts': '1', 'c.ts': '3', 'notes.md': '9' }
  expect(changedFiles(now, { 'a.ts': '1', 'c.ts': 'old' })).toEqual(['b.ts', 'c.ts'])
  expect(changedFiles(now, now)).toEqual([])
})

test('the steps come from the package scripts: each fix script, and each listed fast check that has a script', () => {
  const pkg = { scripts: { fix: 'x', 'fix:css': 'y', lint: 'l', test: 't', fixture: 'f' }, hook: { fast: ['lint', 'typecheck'] } }
  expect(stepsFrom(pkg)).toEqual({ fix: ['fix', 'fix:css'], fast: ['lint'] })
  expect(stepsFrom({})).toEqual({ fix: [], fast: [] })
})

test('the reason names each failed step with its output', () => {
  const reason = failureReason([
    { step: 'lint', output: 'bad\n' },
    { step: 'typecheck', output: 'TS2322' },
  ])
  expect(reason).toContain('## lint\nbad')
  expect(reason).toContain('## typecheck\nTS2322')
})

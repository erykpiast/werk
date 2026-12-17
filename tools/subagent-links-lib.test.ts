import { expect, test } from 'bun:test'
import { checkSubagentLinks, type Entry } from './subagent-links-lib.ts'

const shipped = [{ file: 'a.md', real: '/repo/shipped/a.md' }]
const check = (entry: Entry) => checkSubagentLinks(shipped, () => entry, '.claude/agents')

test('a link to the shipped file passes', () => {
  expect(check({ kind: 'link', resolved: '/repo/shipped/a.md' })).toEqual([])
})

test('a missing entry, a plain file and a link elsewhere each fail with a line that names the fix', () => {
  expect(check({ kind: 'missing' })[0]).toContain('.claude/agents/a.md is missing')
  expect(check({ kind: 'file' })[0]).toContain('is a plain file')
  expect(check({ kind: 'link', resolved: '/other/a.md' })[0]).toContain('links elsewhere (/other/a.md)')
  expect(check({ kind: 'link', resolved: null })[0]).toContain('a missing target')
})

test('every shipped subagent is checked', () => {
  const two = [...shipped, { file: 'b.md', real: '/repo/shipped/b.md' }]
  expect(checkSubagentLinks(two, () => ({ kind: 'missing' }), 'f')).toHaveLength(2)
})

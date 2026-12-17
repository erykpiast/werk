import { expect, test } from 'bun:test'
import type { Decision } from '@werk/board'
import { decisionLabel, decisionsSection, indexSection, obligationSection } from './decisions.ts'
import { graderPrompt } from './grade.ts'
import { builderPrompt } from './prompt.ts'

const decision: Decision = {
  id: 'v0-01-d2',
  ticket: 'v0/01',
  run: 'v0.r1',
  obligation: 'o',
  question: 'q',
  options: [{ label: 'A', why: 'a' }],
  chosen: 0,
  rule: 'A core stops after 5 minutes.',
  why: 'Nobody wants a stray process.',
  review: 'r',
  card: 'c',
  basis: [],
}

test('a decision is labelled by its ticket and its number among the ticket decisions', () => {
  expect(decisionLabel(decision)).toBe('v0/01 d2')
})

test('the decisions of a run are listed with their rule and why, and a run with none lists nothing', () => {
  expect(decisionsSection([])).toEqual([])
  const lines = decisionsSection([decision])
  expect(lines[0]).toBe('## Decisions made during this run')
  expect(lines).toContain('- v0/01 d2: A core stops after 5 minutes. Nobody wants a stray process.')
  expect(lines.join('\n')).toContain('hold to each as if it were a decided card')
})

test('the obligation text names the obligation and both ways to close it, through the real map', () => {
  const text = obligationSection({ ticket: 'v0/41', obligation: 'build-v0-41-1' }).join('\n')
  expect(text).toContain('card obligation, `build-v0-41-1`')
  expect(text).toContain('WERK_REAL_MAP=1 werk decide v0/41 --question')
  expect(text).toContain('WERK_REAL_MAP=1 werk followed build-v0-41-1 --cards')
  expect(text).toContain('A name, a path, an address, a port, a message format, a tool setting, or the inside of one module is not a decision')
  expect(text).toContain('a call with one option and no --unchallenged is refused')
})

test('the map index lists every decided card and tells the pass to search before it decides', () => {
  const text = indexSection([{ id: 'a', title: 'A card' }]).join('\n')
  expect(text).toContain('- #a — A card')
  expect(text).toContain('werk search "<term>"')
})

const input = { ticket: 'title: T', stories: [], cards: [], checks: ['test'], pass: 1 }

test('a builder prompt holds the obligation, the map index and the decisions of the run, and none of them when the build has none', () => {
  const bare = builderPrompt(input)
  expect(bare).not.toContain('card obligation')
  expect(bare).not.toContain('Decisions made during this run')
  const full = builderPrompt({
    ...input,
    ticketId: 'v0/41',
    obligation: 'build-v0-41-1',
    decisions: [decision],
    index: [{ id: 'a', title: 'A card' }],
  })
  expect(full).toContain('card obligation, `build-v0-41-1`')
  expect(full).toContain('- #a — A card')
  expect(full.indexOf('## Decisions made during this run')).toBeLessThan(full.indexOf('## Last failure'))
  expect(full).toContain('- v0/01 d2: A core stops')
  // An obligation with no ticket id cannot name the call that closes it.
  expect(builderPrompt({ ...input, obligation: 'x' })).not.toContain('card obligation')
})

test('a grader prompt holds the decisions of the run', () => {
  const brief = { whatToBuild: 'w', criteria: [], stories: [], closure: [] }
  const items = [{ id: 'scope', kind: 'scope' as const, text: 's' }]
  expect(graderPrompt({ brief, diff: 'd', items })).not.toContain('Decisions made during this run')
  expect(graderPrompt({ brief, diff: 'd', items, decisions: [decision] })).toContain('- v0/01 d2: A core stops')
})

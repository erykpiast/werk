import { expect, test } from 'bun:test'
import type { Grade } from '@werk/board'
import { GRADER_TOOLS, type GradeBrief, gradeFailure, gradeItems, graderPrompt, parseVerdicts, settleGrade, smallGaps } from './grade.ts'

const brief: GradeBrief = {
  whatToBuild: 'Build the thing.',
  criteria: ['It works.', 'It is fast.'],
  stories: ['88. As a person, I want it.'],
  closure: [{ id: 'a', title: 'Card A', why: 'because', body: 'Body of A.', options: [] }],
}
const items = gradeItems(brief)
const v = (item: string, score: number, extra: Record<string, unknown> = {}) => JSON.stringify({ item, score, gap: score < 3 ? 'gap' : '', ...extra })

test('a grade has an item for each criterion, each closure card and the scope', () => {
  expect(items.map((i) => i.id)).toEqual(['criterion-1', 'criterion-2', 'card:a', 'scope'])
})

test('the grader tools are reads and the three git reads only', () => {
  expect(GRADER_TOOLS).toEqual(['Read', 'Grep', 'Glob', 'Bash(git diff:*)', 'Bash(git log:*)', 'Bash(git show:*)'])
})

test('verdicts are read from lines of JSON, and a line that is anything else is passed over', () => {
  const answer = [
    'Here is my grade:',
    '```',
    v('criterion-1', 4),
    `- ${v('scope', 2, { decision: true, regression: true })}`,
    '{"item": "x", "score": 9}',
    '{broken',
    '```',
  ].join('\n')
  expect(parseVerdicts(answer)).toEqual([
    { item: 'criterion-1', score: 4, gap: '', decision: false, regression: false },
    { item: 'scope', score: 2, gap: 'gap', decision: true, regression: true },
  ])
  expect(parseVerdicts('no verdict here')).toEqual([])
})

test('the prompt holds the diff, What to build, the criteria, the stories and each closure card, and the earlier grade only when there is one', () => {
  const first = graderPrompt({ brief, diff: 'diff --git a b', items })
  for (const part of [
    'diff --git a b',
    'Build the thing.',
    '1. It works.',
    '88. As a person',
    '### #a — Card A',
    'Body of A.',
    '- scope:',
    'name every gap',
  ])
    expect(first).toContain(part)
  expect(first).not.toContain('The earlier grade')
  const earlier: Grade = {
    pass: 1,
    lines: [{ item: 'criterion-1', score: 2, gap: 'it fails on x', decision: false, regression: false, passed: false }],
    missing: [],
  }
  const later = graderPrompt({ brief, diff: '', items, earlier })
  expect(later).toContain('The earlier grade')
  expect(later).toContain('- criterion-1: score 2, gap: it fails on x')
  expect(later).toContain('The diff is empty.')
  expect(later).not.toContain('name every gap')
  expect(graderPrompt({ brief, diff: 'd', items: items.slice(1, 2), reask: true })).toContain('left out some items')
})

test('a first grade fails every line under 3 and leaves out an item with no verdict', () => {
  const { grade } = settleGrade({ pass: 1, items, verdicts: parseVerdicts([v('criterion-1', 5), v('criterion-2', 2), v('scope', 3)].join('\n')) })
  expect(grade.lines.map((l) => [l.item, l.passed])).toEqual([
    ['criterion-1', true],
    ['criterion-2', false],
    ['scope', true],
  ])
  expect(grade.missing).toEqual(['card:a'])
})

test('a later grade fails a line that failed before while its score is low, and a passed line only on a regression', () => {
  const earlier: Grade = {
    pass: 1,
    lines: [
      { item: 'criterion-1', score: 2, gap: 'g', decision: false, regression: false, passed: false },
      { item: 'criterion-2', score: 5, gap: '', decision: false, regression: false, passed: true },
      { item: 'card:a', score: 4, gap: '', decision: false, regression: false, passed: true },
    ],
    missing: ['scope'],
  }
  const verdicts = parseVerdicts([v('criterion-1', 4), v('criterion-2', 2), v('card:a', 1, { regression: true }), v('scope', 2)].join('\n'))
  const { grade } = settleGrade({ pass: 2, items, verdicts, earlier })
  expect(Object.fromEntries(grade.lines.map((l) => [l.item, l.passed]))).toEqual({
    'criterion-1': true,
    'criterion-2': true,
    'card:a': false,
    scope: false,
  })
  expect(gradeFailure(grade, items)?.lines).toEqual(['card:a', 'scope'])
})

test('the ledger keeps the earlier line of an item that this grade leaves out, and drops an item that is gone', () => {
  const earlier: Grade = {
    pass: 1,
    lines: [
      { item: 'criterion-1', score: 2, gap: 'g', decision: false, regression: false, passed: false },
      { item: 'criterion-9', score: 2, gap: 'g', decision: false, regression: false, passed: false },
    ],
    missing: [],
  }
  const { grade, ledger } = settleGrade({ pass: 2, items, verdicts: parseVerdicts(v('scope', 5)), earlier })
  expect(grade.missing).toEqual(['criterion-1', 'criterion-2', 'card:a'])
  expect(ledger.lines.map((l) => l.item)).toEqual(['scope', 'criterion-1'])
  expect(gradeFailure(grade, items)).toBeUndefined()
})

test('a failure lists each failed line with its gap, and it is a person gap only when every failed line needs a decision', () => {
  const settled = (verdicts: string[]) => settleGrade({ pass: 1, items, verdicts: parseVerdicts(verdicts.join('\n')) }).grade
  const mixed = gradeFailure(settled([v('criterion-1', 2, { decision: true }), v('criterion-2', 1)]), items)
  expect(mixed?.class).toBe('judge')
  expect(mixed?.failure).toContain('- criterion-1 (It works.): score 2, needs a decision. Gap: gap')
  expect(mixed?.failure).toContain('- criterion-2 (It is fast.): score 1. Gap: gap')
  expect(gradeFailure(settled([v('criterion-1', 2, { decision: true })]), items)?.class).toBe('person-gap')
  expect(gradeFailure(settled([v('criterion-1', 2, { gap: '' })]), items)?.failure).toContain('the grader named none')
})

test('a small gap is a failed line on a built card, one point under a pass, that no person must settle', () => {
  const grade = (verdicts: string[]) => settleGrade({ pass: 1, items, verdicts: parseVerdicts(verdicts.join('\n')) }).grade
  const built = new Set(['a'])
  expect(smallGaps(grade([v('card:a', 2)]), built)).toEqual([{ item: 'card:a', gap: 'gap' }])
  // A pass of every line, or a line that is not small, leaves no deferral.
  expect(smallGaps(grade([v('card:a', 4)]), built)).toBeUndefined()
  expect(smallGaps(grade([v('criterion-1', 2)]), built)).toBeUndefined()
  expect(smallGaps(grade([v('scope', 2)]), built)).toBeUndefined()
  expect(smallGaps(grade([v('card:a', 1)]), built)).toBeUndefined()
  expect(smallGaps(grade([v('card:a', 2, { decision: true })]), built)).toBeUndefined()
  expect(smallGaps(grade([v('card:a', 2, { gap: '' })]), built)).toBeUndefined()
  expect(smallGaps(grade([v('card:a', 2)]), new Set())).toBeUndefined()
  // One line that is not small keeps the whole grade from deferring.
  expect(smallGaps(grade([v('card:a', 2), v('criterion-2', 2)]), built)).toBeUndefined()
})

test('a waived line fails the ticket no more, in a first grade too, unless the grader marks a regression', () => {
  const waived = new Set(['criterion-1', 'card:a'])
  const verdicts = parseVerdicts([v('criterion-1', 1), v('criterion-2', 2), v('card:a', 1, { regression: true }), v('scope', 5)].join('\n'))
  const { grade } = settleGrade({ pass: 1, items, verdicts, waived })
  expect(Object.fromEntries(grade.lines.map((l) => [l.item, l.passed]))).toEqual({
    'criterion-1': true,
    'criterion-2': false,
    'card:a': false,
    scope: true,
  })
})

test('the first answer is asked for a line on the obligation record that is advice, and a re-ask is not', () => {
  const obligation = { status: 'followed' as const, followed: ['a', 'b'] }
  const text = graderPrompt({ brief, diff: 'd', items, obligation })
  expect(text).toContain('## The obligation record')
  expect(text).toContain('named these cards as the ones they followed: #a, #b')
  expect(text).toContain('"record"')
  expect(text).toContain('fails no pass')
  expect(graderPrompt({ brief, diff: 'd', items, obligation: { status: 'decided', followed: [] } })).toContain('recorded the decisions listed above')
  expect(graderPrompt({ brief, diff: 'd', items, obligation: { status: 'open', followed: [] } })).toContain('recorded nothing for this build yet')
  expect(graderPrompt({ brief, diff: 'd', items, obligation, reask: true })).not.toContain('The obligation record')
  expect(graderPrompt({ brief, diff: 'd', items })).not.toContain('The obligation record')
  expect(text).toContain('mark the one you recommend with the word "recommended"')
})

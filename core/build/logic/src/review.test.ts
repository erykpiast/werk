import { expect, test } from 'bun:test'
import {
  blocks,
  changesScreen,
  findingText,
  parseFindings,
  REVIEW_LIMIT,
  REVIEWER_TOOLS,
  reviewerPrompt,
  reviewFailure,
  screenshotsOf,
  visualPrompt,
} from './review.ts'

const f = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({ area: 'design', severity: 'HIGH', file: 'a.ts', line: 3, impact: 'it breaks', fix: 'change it', ...extra })

test('the reviewer reads with the grader tool list, and a build reviews twice at most', () => {
  expect(REVIEWER_TOOLS).toEqual(['Read', 'Grep', 'Glob', 'Bash(git diff:*)', 'Bash(git log:*)', 'Bash(git show:*)'])
  expect(REVIEW_LIMIT).toBe(2)
})

test('findings are read from lines of JSON, and a line that is anything else is passed over', () => {
  const found = parseFindings(['Review:', `- ${f()}`, '{broken', '{"x": 1}', '[1]', 'null', f({ severity: 'low', line: 'x', file: 5 })].join('\n'))
  expect(found).toEqual([
    { area: 'design', severity: 'HIGH', file: 'a.ts', line: 3, impact: 'it breaks', fix: 'change it' },
    { area: 'design', severity: 'low', file: '', line: null, impact: 'it breaks', fix: 'change it' },
  ])
})

test('only CRITICAL and HIGH block, whatever the case, and a missing or unknown severity blocks nothing', () => {
  const [critical, high, medium, low, none, odd] = ['CRITICAL', 'high', 'MEDIUM', 'LOW', '', 'URGENT'].map(
    (severity) => parseFindings(f({ severity }))[0],
  )
  expect([critical, high].map((x) => x && blocks(x))).toEqual([true, true])
  expect([medium, low, none, odd].map((x) => x && blocks(x))).toEqual([false, false, false, false])
})

test('a failure holds each blocking finding and none of the others', () => {
  const findings = parseFindings(
    [f(), f({ severity: 'LOW', impact: 'a style point' }), f({ area: 'tests', file: 'b.ts', line: 9, severity: 'CRITICAL' })].join('\n'),
  )
  const failed = reviewFailure('the reviewer', findings)
  expect(failed?.failure).toContain('the reviewer failed:')
  expect(failed?.failure).toContain('- [HIGH] design, a.ts:3: it breaks Fix: change it')
  expect(failed?.failure).toContain('- [CRITICAL] tests, b.ts:9')
  expect(failed?.failure).not.toContain('a style point')
  expect(failed?.lines).toEqual(['design:a.ts:3', 'tests:b.ts:9'])
  expect(reviewFailure('the reviewer', parseFindings(f({ severity: 'LOW' })))).toBeUndefined()
  expect(reviewFailure('the reviewer', [])).toBeUndefined()
})

test('a single blocking finding reads in the singular, and a bare finding names what it lacks', () => {
  expect(reviewFailure('the reviewer', parseFindings(f()))?.failure).toContain('1 finding of severity')
  expect(findingText({ area: '', severity: '', file: '', line: null, impact: '', fix: '' })).toBe(
    '- [no severity] no area, no file named: no impact named Fix: none named',
  )
  expect(reviewFailure('j', [{ area: '', severity: 'HIGH', file: '', line: null, impact: '', fix: '' }])?.lines).toEqual(['finding:'])
})

test('the reviewer prompt holds the diff, the ticket and the five areas, and says what an empty diff is', () => {
  const prompt = reviewerPrompt({ whatToBuild: 'Build it.', diff: '+x' })
  for (const word of [
    '+x',
    'Build it.',
    '- design:',
    '- maintainability:',
    '- tests:',
    '- security and dependencies:',
    '- performance:',
    'CRITICAL, HIGH, MEDIUM or LOW',
  ])
    expect(prompt).toContain(word)
  const empty = reviewerPrompt({ whatToBuild: '', diff: ' ' })
  expect(empty).toContain('The diff is empty.')
  expect(empty).toContain('The ticket has no description.')
})

test('a diff changes a screen when it changes a component, a style or a page, and not a test of one', () => {
  expect(changesScreen(['client/src/Card.tsx'])).toBe(true)
  expect(changesScreen(['core/a.ts', 'client/app.css'])).toBe(true)
  expect(changesScreen(['page.html'])).toBe(true)
  expect(changesScreen(['core/a.ts', 'README.md', 'client/src/Card.test.tsx', 'e2e/card.e2e.ts', 'e2e/support/x.tsx', 'client/Card.spec.tsx'])).toBe(
    false,
  )
  expect(changesScreen([])).toBe(false)
})

test('the screenshots of a folder are its image files, in order', () => {
  expect(screenshotsOf(['b.png', 'notes.txt', 'a.JPG', 'c.webp'])).toEqual(['a.JPG', 'b.png', 'c.webp'])
})

test('the visual prompt lists the screenshots and the diff, and leaves the faults of a program to the checks', () => {
  const prompt = visualPrompt({ diff: '+x', shots: ['/s/a.png', '/s/b.png'] })
  expect(prompt).toContain('- /s/a.png')
  expect(prompt).toContain('- /s/b.png')
  expect(prompt).toContain('+x')
  expect(prompt).toContain('is a check and not your finding')
  expect(visualPrompt({ diff: '', shots: [] })).toContain('The diff is empty.')
})

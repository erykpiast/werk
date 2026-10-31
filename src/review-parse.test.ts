import { describe, expect, test } from 'bun:test'
import { parseFindings, reviewPrompt } from './review-parse.ts'
import { REVIEW_AREAS } from './rubric.ts'

describe('reviewPrompt', () => {
  test('one area, its question, the severities, the base and the diff', () => {
    const tests = REVIEW_AREAS.find((a) => a.key === 'tests')!
    const p = reviewPrompt(tests, 'abc123', 'diff --git a/x b/x')
    expect(p).toContain('You are a code reviewer for one area: Tests.')
    expect(p).toContain(`Review only this area: ${tests.ask}.`)
    expect(p).toContain('(CRITICAL, HIGH, MEDIUM, LOW)')
    expect(p).toContain('CRITICAL and HIGH fail the build')
    expect(p).toContain('`git diff abc123 HEAD`')
    expect(p).toContain('```diff\ndiff --git a/x b/x\n```')
  })
})

describe('parseFindings', () => {
  test('each finding is tagged with the area; the severity is upper-cased; wrong-typed fields are dropped', () => {
    const text = JSON.stringify([
      { severity: 'high', file: 'a.ts', line: 3, impact: 'breaks', fix: 'fix it' },
      { severity: 'LOW', file: 7, line: '3', impact: 'small', fix: null },
      { severity: 'HIGH', file: 'b.ts' },
    ])
    expect(parseFindings(text, 'tests')).toEqual([
      { area: 'tests', severity: 'HIGH', file: 'a.ts', line: 3, impact: 'breaks', fix: 'fix it' },
      { area: 'tests', severity: 'LOW', file: undefined, line: undefined, impact: 'small', fix: undefined },
    ])
  })

  // #lp-prod-review-unknown-severity: recorded as written, or as UNKNOWN, never as blocking.
  test('an unknown severity is recorded as written and a missing one as UNKNOWN', () => {
    const out = parseFindings('[{"severity": "BLOCKER", "impact": "a"}, {"impact": "b"}]', 'design')
    expect(out as unknown).toEqual([
      { area: 'design', severity: 'BLOCKER', file: undefined, line: undefined, impact: 'a', fix: undefined },
      { area: 'design', severity: 'UNKNOWN', file: undefined, line: undefined, impact: 'b', fix: undefined },
    ])
  })

  test('an empty array is no finding; an answer with no array is unreadable', () => {
    expect(parseFindings('Nothing found.\n```json\n[]\n```', 'design')).toEqual([])
    expect(parseFindings('all good', 'design')).toBe('the reviewer did not answer with a JSON array')
  })
})

describe('the final review (#build-review-final)', () => {
  test('one prompt names every area, and a finding keeps the area it names', async () => {
    const { finalReviewPrompt } = await import('./review-parse.ts')
    const p = finalReviewPrompt('abc', 'the diff')
    for (const a of REVIEW_AREAS) expect(p).toContain(`- ${a.key}: ${a.ask}`)
    expect(p).toContain('`git diff abc HEAD`')
    expect(p).toContain('send the change back to the builder once')
    expect(parseFindings('[{"area": "tests", "severity": "HIGH", "impact": "x"}, {"severity": "LOW", "impact": "y"}]', 'review')).toEqual([
      { area: 'tests', severity: 'HIGH', file: undefined, line: undefined, impact: 'x', fix: undefined },
      { area: 'review', severity: 'LOW', file: undefined, line: undefined, impact: 'y', fix: undefined },
    ])
  })
})

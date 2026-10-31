import { describe, expect, test } from 'bun:test'
import { DEFAULT_CHECKS, isMakeCheck, isStaticCheck, PRODUCTION_RUBRIC, stageChecks } from './rubric.ts'

describe('the production rubric (#lp-rubric-prod)', () => {
  test('every check is a make target (#lp-checks-scripts)', () => {
    expect(PRODUCTION_RUBRIC.checks).toEqual(['make test', 'make test-coverage', 'make typecheck', 'make lint', 'make e2e'])
    // An empty `## Checks` section means the rubric's checks: one list (#st-ticket-own-checks).
    expect(DEFAULT_CHECKS).toEqual(PRODUCTION_RUBRIC.checks)
    expect(DEFAULT_CHECKS.every(isMakeCheck)).toBe(true)
    expect(isMakeCheck('bun test')).toBe(false)
    expect(isMakeCheck('make test && rm -rf /')).toBe(false)
  })

  test('five review areas; CRITICAL and HIGH block', () => {
    expect(PRODUCTION_RUBRIC.review.areas.map((a) => a.key)).toEqual(['design', 'maintainability', 'tests', 'security', 'performance'])
    expect(PRODUCTION_RUBRIC.review.blocking).toEqual(['CRITICAL', 'HIGH'])
    expect(PRODUCTION_RUBRIC.judgements.pass).toBe(3)
  })
})

describe('the stages of the checks (#build-stages)', () => {
  test('a type check and a lint are static, and every other check runs the code', () => {
    expect(['make typecheck', 'make lint', 'bun run lint'].map(isStaticCheck)).toEqual([true, true, true])
    expect(['make test', 'make test-coverage', 'make e2e', 'make linter-fixtures'].map(isStaticCheck)).toEqual([false, false, false, false])
  })

  test('the default checks split into the static two and the three that run the code, in the ticket order', () => {
    expect(stageChecks(DEFAULT_CHECKS)).toEqual({ stat: [2, 3], run: [0, 1, 4] })
  })
})

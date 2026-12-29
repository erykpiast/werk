import { describe, expect, test } from 'bun:test'
import {
  affectedEnv,
  CHANGED_SINCE_ENV,
  DEFAULT_CHECKS,
  fullSuiteChecks,
  isMakeCheck,
  isStaticCheck,
  isTestCheck,
  PRODUCTION_RUBRIC,
  stageChecks,
} from './rubric.ts'

describe('the production rubric (#pipe-rubric)', () => {
  test('every check is a make target (#pipe-check-make)', () => {
    expect(PRODUCTION_RUBRIC.checks).toEqual(['make test', 'make test-coverage', 'make typecheck', 'make lint', 'make e2e'])
    // An empty `## Checks` section means the rubric's checks: one list (#plan-ticket-checks).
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

describe('the change set and the full suite (#pipe-affected-tests, #build-full-suite-main)', () => {
  test('werk names the change set to a make target by one setting', () => {
    expect(CHANGED_SINCE_ENV).toBe('WERK_CHANGED_SINCE')
    expect(affectedEnv('abc123')).toEqual({ WERK_CHANGED_SINCE: 'abc123' })
  })

  test('the full suite is every test check once, with no static check', () => {
    expect(fullSuiteChecks(['make test', 'make lint', 'make e2e', 'make test', 'make typecheck'])).toEqual(['make test', 'make e2e'])
    expect(fullSuiteChecks(['make typecheck'])).toEqual([])
  })

  test('the unit tests run beside the coverage run, which can leave tests out', () => {
    expect(fullSuiteChecks(DEFAULT_CHECKS)).toEqual(['make test', 'make test-coverage', 'make e2e'])
  })
})

describe('which checks have a hard time limit (#build-check-time-hard)', () => {
  test('a make check that runs the code; a static check, an install or a plain command has rounds', () => {
    expect(['make test', 'make test-coverage', 'make e2e'].map(isTestCheck)).toEqual([true, true, true])
    expect(['make lint', 'make typecheck', 'bun install --frozen-lockfile', 'sleep 1'].map(isTestCheck)).toEqual([
      false,
      false,
      false,
      false,
    ])
  })
})

import { expect, test } from 'bun:test'
import { BASE_TTL_MS, baseFresh, ELSEWHERE_MS, maskedByBase, redTests, sameElsewhere, testId } from './red-tests.ts'

test('the red tests of a bun run come back once each and sorted, with the timing and the colour codes cut off', () => {
  const output = [
    '\u001b[31m(fail) b suite > adds an item [1.20ms]\u001b[0m',
    '(pass) good',
    '(fail) a test',
    'error: 2 tests failed:',
    '(fail) b suite > adds an item [1.20ms]',
  ].join('\n')
  expect(redTests(output)).toEqual(['a test', 'b suite > adds an item'])
})

test('the red tests of a browser run come from its numbered failures, and an output that names no test gives none', () => {
  expect(redTests('  1) [chromium] › home.e2e.ts:3:1 › opens the map\n  2) [chromium] › card.e2e.ts:4:1 › shows a card\n')).toEqual([
    '[chromium] › card.e2e.ts:4:1 › shows a card',
    '[chromium] › home.e2e.ts:3:1 › opens the map',
  ])
  expect(redTests('make: *** [test] Error 1')).toEqual([])
})

test('a candidate is masked only when it names a red test and every one of them is red on the base', () => {
  expect(maskedByBase(['a', 'b'], ['b', 'a', 'c'])).toBe(true)
  expect(maskedByBase(['a', 'd'], ['a', 'b'])).toBe(false)
  expect(maskedByBase([], ['a'])).toBe(false)
})

test('a base result serves for ten minutes and no longer, and never before it was taken', () => {
  expect(baseFresh(1000, 1000 + BASE_TTL_MS - 1)).toBe(true)
  expect(baseFresh(1000, 1000 + BASE_TTL_MS)).toBe(false)
  expect(baseFresh(1000, 999)).toBe(false)
})

test('the same red tests in another build within the hour make the failure the same, and other ids or an older build do not', () => {
  const now = Date.parse('2026-01-01T12:00:00Z')
  const ids = [testId('test', 'adds an item'), 'check:test']
  const other = (at: string, red: string[]) => ({ at, ids: red })
  expect(sameElsewhere(ids, [other('2026-01-01T11:30:00Z', [testId('test', 'adds an item'), testId('test', 'more')])], now)).toBe(true)
  expect(sameElsewhere(ids, [other('2026-01-01T11:30:00Z', [testId('test', 'another')])], now)).toBe(false)
  expect(sameElsewhere(ids, [other(new Date(now - ELSEWHERE_MS).toISOString(), [testId('test', 'adds an item')])], now)).toBe(false)
  expect(sameElsewhere(ids, [other('not a date', [testId('test', 'adds an item')])], now)).toBe(false)
  expect(sameElsewhere(ids, [other('2026-01-01T12:30:00Z', [testId('test', 'adds an item')])], now)).toBe(false)
  expect(sameElsewhere(['check:lint'], [other('2026-01-01T11:30:00Z', ['check:lint'])], now)).toBe(false)
})

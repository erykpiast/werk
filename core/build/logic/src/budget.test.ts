import { expect, test } from 'bun:test'
import { budgetSpent, median, moneyLines, moneyVerdict, usd } from './budget.ts'

test('the median of no totals is 0, of an odd list the middle one, of an even list the mean of the middle two', () => {
  expect(median([])).toBe(0)
  expect(median([9, 1, 5])).toBe(5)
  expect(median([4, 1, 3, 2])).toBe(2.5)
})

test('before five tickets are green the flag is 20 dollars and the stop keeps the ratio of ten to three', () => {
  expect(moneyLines([])).toEqual({ flag: 20, stop: (20 * 10) / 3 })
  expect(moneyLines([1, 2, 3, 4]).flag).toBe(20)
})

test('from five green tickets the lines are three and ten times their median', () => {
  expect(moneyLines([10, 10, 10, 1, 50])).toEqual({ flag: 30, stop: 100 })
})

test('with two green tickets a ticket at 70 dollars stops, and one at 50 is flagged and goes on', () => {
  expect(moneyVerdict(70, [3, 4])).toMatchObject({ flagged: true, stopped: true })
  expect(moneyVerdict(50, [3, 4])).toMatchObject({ flagged: true, stopped: false })
  expect(moneyVerdict(20, [3, 4])).toMatchObject({ flagged: false, stopped: false })
})

test('with five green tickets of median 10 dollars a ticket at 35 is flagged and keeps building', () => {
  expect(moneyVerdict(35, [8, 9, 10, 11, 12])).toMatchObject({ flagged: true, stopped: false })
  expect(moneyVerdict(30, [8, 9, 10, 11, 12])).toMatchObject({ flagged: false, stopped: false })
  expect(moneyVerdict(101, [8, 9, 10, 11, 12]).stopped).toBe(true)
})

test('a run is past its budget only when it has one and its builds cost more', () => {
  expect(budgetSpent(undefined, 1000)).toBe(false)
  expect(budgetSpent(10, 10)).toBe(false)
  expect(budgetSpent(10, 10.5)).toBe(true)
  expect(usd(66.666)).toBe('$66.67')
})

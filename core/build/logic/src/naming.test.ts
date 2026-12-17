import { expect, test } from 'bun:test'
import { branchName, runIdFor, sessionTag, ticketWord } from './naming.ts'

test('a ticket has one branch, one word and one session tag, and none holds a character a run id or step id refuses', () => {
  expect(branchName('v0/25')).toBe('werk-build/v0-25')
  expect(ticketWord('app-login/03')).toBe('app-login-03')
  expect(sessionTag('v0.r1', 'v0/25', 2, 3)).toBe('v0.r1.v0-25.b2.p3')
  expect(sessionTag('v0.r1', 'v0/25', 2, 3)).toMatch(/^[A-Za-z0-9][A-Za-z0-9._-]*$/)
})

test('a run id counts the earlier runs of the subtree', () => {
  expect(runIdFor('v0', 0)).toBe('v0.r1')
  expect(runIdFor('v0', 2)).toBe('v0.r3')
})

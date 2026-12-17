import { expect, test } from 'bun:test'
import { actorOf, reasonOf } from './board-cli.ts'
import { UsageError } from './registry.ts'

test('the actor is the one named in the environment, and an agent when none is named', () => {
  expect(actorOf({})).toBe('agent')
  expect(actorOf({ WERK_ACTOR: '  ' })).toBe('agent')
  expect(actorOf({ WERK_ACTOR: ' eryk ' })).toBe('eryk')
})

test('a call with no reason flag cannot be read, and an empty reason is passed on for the board to refuse', () => {
  const ctx = (flags: Record<string, string | boolean>) => ({ args: [], flags, cwd: '', env: {}, out() {}, err() {} })
  expect(() => reasonOf(ctx({}))).toThrow(UsageError)
  expect(reasonOf(ctx({ reason: '' }))).toBe('')
  expect(reasonOf(ctx({ reason: 'why' }))).toBe('why')
})

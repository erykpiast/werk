import { expect, test } from 'bun:test'
import { decided, fold, reopen } from '../events/testkit.ts'
import { Refusal } from '../refusal.ts'
import { planReopen } from './reopen.ts'

const state = fold(...decided('a'), ...decided('b', ['a']), ...decided('c', ['b']))

test('a reopen with no reason is invalidated, and the lines name the cards it marks stale', () => {
  const plan = planReopen(state, { id: '#a', why: 'wrong' })
  expect(plan.events).toEqual([{ type: 'map:reopened', id: 'a', reason: 'invalidated', why: 'wrong' }])
  expect(plan.lines[0]).toBe('#a is reopened as invalidated')
  expect(plan.lines[1]).toContain('marked stale: #b')
  expect(plan.lines[1]).not.toContain('#c')
})

test('a postponed reopen names the cards it pauses at any distance', () => {
  const plan = planReopen(state, { id: 'a', reason: 'postponed' })
  expect(plan.events[0]).toMatchObject({ reason: 'postponed', why: '' })
  expect(plan.lines[1]).toContain('paused: #b, #c')
})

test('a reopen of a postponed card replaces its postponement in the preview', () => {
  const held = fold(...decided('a'), ...decided('b', ['a']), reopen('a', 'postponed'))
  const plan = planReopen(held, { id: 'a', reason: 'rejected' })
  expect(plan.lines.join('\n')).toContain('marked stale: #b')
  expect(plan.lines.join('\n')).not.toContain('paused')
})

test('a reopen needs an id and a known reason', () => {
  expect(() => planReopen(state, { id: '' })).toThrow(Refusal)
  expect(() => planReopen(state, { id: 'a', reason: 'later' })).toThrow('postponed, invalidated or rejected')
})

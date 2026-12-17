import { describe, expect, test } from 'bun:test'
import { checkBlockedBy, checkCardsCited, checkStoriesDelivered } from './set.ts'
import type { Ticket } from './types.ts'

const t = (number: number, over: Partial<Ticket> = {}): Ticket => ({
  file: `0${number}-t.md`,
  number,
  cites: [],
  blockedBy: [],
  stories: [],
  ...over,
})

describe('checkCardsCited', () => {
  test('lists each uncited card in one failure that blocks no ticket', () => {
    const failures = checkCardsCited([t(1, { cites: ['a'] })], ['a', 'b', 'c', 'b'])
    expect(failures).toEqual([{ file: 'ticket set', check: 'cards-cited', field: 'cites', message: 'no ticket cites: b, c', blocks: [] }])
  })
  test('passes when every card is cited', () => {
    expect(checkCardsCited([t(1, { cites: ['a', 'b'] })], ['a', 'b'])).toEqual([])
  })
})

describe('checkStoriesDelivered', () => {
  test('names an undelivered story and a story the spec lacks', () => {
    const messages = checkStoriesDelivered([t(1, { stories: [1, 9] })], [2, 1]).map((failure) => failure.message)
    expect(messages).toEqual(['no ticket delivers story 2', '01-t.md lists story 9, which the spec lacks'])
  })
  test('passes when the numbers match', () => {
    expect(checkStoriesDelivered([t(1, { stories: [1, 2] })], [1, 2])).toEqual([])
  })
})

describe('checkBlockedBy', () => {
  test('names only the ticket with a missing blocker', () => {
    const failures = checkBlockedBy([t(1), t(2, { blockedBy: [1, 7] })], [])
    expect(failures).toHaveLength(1)
    expect(failures[0]).toMatchObject({ blocks: ['02-t.md'], message: '02-t.md is blocked by 7, which is not a ticket of the set' })
  })
  test('an archived number is a known blocker', () => {
    expect(checkBlockedBy([t(2, { blockedBy: [1] })], [1])).toEqual([])
  })
  test('a ticket that blocks itself is a cycle of one', () => {
    const failures = checkBlockedBy([t(3, { blockedBy: [3] })], [])
    expect(failures).toHaveLength(1)
    expect(failures[0]).toMatchObject({ message: 'cycle of 1: 03-t.md', blocks: ['03-t.md'] })
  })
  test('a cycle is one failure naming every ticket on it, not the ticket that waits on it', () => {
    const failures = checkBlockedBy([t(1, { blockedBy: [2] }), t(2, { blockedBy: [3] }), t(3, { blockedBy: [1] }), t(4, { blockedBy: [1] })], [])
    expect(failures).toHaveLength(1)
    expect(failures[0]?.blocks).toEqual(['01-t.md', '02-t.md', '03-t.md'])
  })
  test('a chain has no cycle', () => {
    expect(checkBlockedBy([t(1), t(2, { blockedBy: [1] }), t(3, { blockedBy: [1, 2] })], [])).toEqual([])
  })
})

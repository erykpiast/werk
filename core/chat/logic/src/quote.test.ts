import { expect, test } from 'bun:test'
import { findQuote, quoteProblem, startsIn } from './quote.ts'
import type { ChatKind, ChatLine } from './types.ts'

const line = (text: string, kind: ChatKind = 'spoken', over: Partial<ChatLine> = {}): ChatLine => ({
  speaker: 'person',
  at: '2026-01-01T00:00:00Z',
  session: 's1',
  kind,
  text,
  ...over,
})

test('every start is counted, overlaps included', () => {
  expect(startsIn('aaa', 'aa')).toEqual([0, 1])
  expect(startsIn('the grid wins, and the grid is faster.', 'the grid')).toEqual([0, 19])
})

test('a unique phrase in a spoken message gives its zero-based position and span', () => {
  const found = findQuote([line('hello'), line('We pick a grid.')], 'pick a grid')
  expect(found).toMatchObject({ found: 'one', message: 1, start: 3, end: 14 })
})

test('a phrase in two messages names the number of messages, and one twice in a message names the number of matches', () => {
  const lines = [line('We pick a grid.'), line('the grid wins, and the grid is faster.')]
  const two = findQuote(lines, 'grid')
  expect(two).toEqual({ found: 'messages', count: 2 })
  expect(quoteProblem(two, 'chat')).toContain('2 messages')
  const within = findQuote(lines, 'the grid')
  expect(within).toEqual({ found: 'within', message: 1, count: 2 })
  expect(quoteProblem(within, 'chat')).toContain('2 times in message 1')
  expect(findQuote([line('aaa')], 'aa')).toEqual({ found: 'within', message: 0, count: 2 })
})

test('words only in a tool result, a tool call or tooling text do not match, and empty words match nothing', () => {
  const lines = [line('ran it'), line('seats are billed', 'tool_result'), line('seats', 'tool_call'), line('seats', 'tooling')]
  expect(findQuote(lines, 'seats')).toEqual({ found: 'none' })
  expect(findQuote(lines, '')).toEqual({ found: 'none' })
  expect(quoteProblem({ found: 'none' }, 'chat')).toContain('no exact match')
})

test('a match in a message with no time or no session is refused, and an unreadable line still counts for the position', () => {
  const unreadable = line('', 'unreadable')
  const noSession = findQuote([unreadable, line('hello there', 'spoken', { session: '' })], 'hello')
  expect(noSession).toEqual({ found: 'unattributed', message: 1, missing: ['session'] })
  expect(quoteProblem(noSession, 'chat')).toContain('no session')
  expect(findQuote([line('hello', 'spoken', { at: '', session: '' })], 'hello')).toMatchObject({ missing: ['time', 'session'] })
  expect(quoteProblem(findQuote([unreadable, line('hi')], 'hi'), 'chat')).toBeUndefined()
})

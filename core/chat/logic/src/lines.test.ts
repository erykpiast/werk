import { expect, test } from 'bun:test'
import {
  cardBlock,
  cardReminder,
  isNoSuchSession,
  isUnretryable,
  type OpenCard,
  parseStoredLine,
  readMessages,
  serializeLine,
  turnText,
} from './lines.ts'
import type { ChatLine } from './types.ts'

const line: ChatLine = { speaker: 'person', at: '2026-01-01T00:00:00.000Z', session: 's1', kind: 'spoken', text: 'hi' }

test('a line is stored as one JSON line and read back whole', () => {
  const stored = serializeLine(line)
  expect(stored.endsWith('\n')).toBe(true)
  expect(stored.trim().includes('\n')).toBe(false)
  expect(parseStoredLine(stored.trim())).toEqual(line)
})

test('a line that cannot be read, or has an unknown kind, keeps its place and holds no text', () => {
  const bad: ChatLine = { speaker: 'agent', at: '', session: '', kind: 'unreadable', text: '' }
  expect(parseStoredLine('not json')).toEqual(bad)
  expect(parseStoredLine('3')).toEqual(bad)
  expect(parseStoredLine('null')).toEqual(bad)
  expect(parseStoredLine(JSON.stringify({ ...line, kind: 'weird' }))).toEqual(bad)
  expect(parseStoredLine(JSON.stringify({ ...line, speaker: 'robot' }))).toEqual(bad)
  expect(parseStoredLine(JSON.stringify({ ...line, text: 4 }))).toEqual(bad)
})

test('a file reads as its lines in order, and a blank line is no message', () => {
  const text = `${serializeLine(line)}\ngarbage\n${serializeLine({ ...line, text: 'two' })}`
  expect(readMessages(text).map((m) => m.text)).toEqual(['hi', '', 'two'])
  expect(readMessages('')).toEqual([])
})

const card: OpenCard = {
  id: 'retry',
  title: 'Checkout retries',
  kind: 'card',
  status: 'decided',
  why: 'A failed charge\n is tried again.',
  children: [{ id: 'retry-cap', title: 'Three tries' }],
  dependsOn: [],
}

test('the whole card is a block of labelled lines, and a line with nothing to say is left out', () => {
  expect(cardBlock('retry', card)).toBe(
    '[the map is now at #retry — Checkout retries]\nkind: card\nstatus: decided\nwhy: A failed charge is tried again.\nchildren: #retry-cap Three tries',
  )
  const full = cardBlock('retry', { ...card, who: 'you', dependsOn: [{ id: 'pay', title: 'Payments' }] })
  expect(full).toContain('who decides: you')
  expect(full).toContain('depends_on: #pay Payments')
})

test('an id that the map does not hold still goes out, saying so', () => {
  expect(cardBlock('gone', undefined)).toBe('[the map is now at #gone — the map holds no card with this id]')
  expect(cardReminder('gone', undefined)).toBe('[still on #gone — the map holds no card with this id]')
})

test('the reminder is one line with the id and title, and the turn text puts the card line before the words', () => {
  expect(cardReminder('retry', card)).toBe('[still on #retry — Checkout retries]')
  expect(turnText('go', '[still on #a — A]')).toBe('[still on #a — A]\n\ngo')
})

test('a stored line keeps its turn name', () => {
  expect(parseStoredLine(serializeLine({ ...line, turn: 'm1' }).trim()).turn).toBe('m1')
})

test('a login problem, a missing credential, a bad flag or a missing session is one that a retry cannot fix', () => {
  for (const error of ['Not logged in', 'Invalid API key', 'error: unknown option --x', 'No conversation found with session ID: a'])
    expect(isUnretryable(error)).toBe(true)
  expect(isUnretryable('the agent exited with code 1 before it ended its turn: boom')).toBe(false)
  expect(isUnretryable(undefined)).toBe(false)
})

test('only the no-such-session message of Claude Code reads as a missing session', () => {
  expect(isNoSuchSession('No conversation found with session ID: abc')).toBe(true)
  expect(isNoSuchSession('the agent exited with code 1: login required')).toBe(false)
  expect(isNoSuchSession(undefined)).toBe(false)
})

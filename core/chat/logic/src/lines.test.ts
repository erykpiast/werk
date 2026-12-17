import { expect, test } from 'bun:test'
import { isNoSuchSession, openCardText, parseStoredLine, readMessages, serializeLine, turnText } from './lines.ts'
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

test('the turn text names the open card before the words, and holds only the words with no card', () => {
  expect(openCardText('#a')).toBe('The person has the card #a open.')
  expect(turnText('go', 'a')).toBe('The person has the card #a open.\n\ngo')
  expect(turnText('go', undefined)).toBe('go')
})

test('only the no-such-session message of Claude Code reads as a missing session', () => {
  expect(isNoSuchSession('No conversation found with session ID: abc')).toBe(true)
  expect(isNoSuchSession('the agent exited with code 1: login required')).toBe(false)
  expect(isNoSuchSession(undefined)).toBe(false)
})

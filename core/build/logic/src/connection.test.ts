import { expect, test } from 'bun:test'
import {
  CONNECTION_STALE_MS,
  connectionState,
  connectionStatusText,
  endedOffline,
  parseConnectionStatus,
  showsConnectionError,
} from './connection.ts'

test('a fresh status reads as it says, and a status a minute old or no status reads as none', () => {
  const now = 1_000_000
  expect(connectionState({ state: 'down', at: now - 1000 }, now)).toBe('down')
  expect(connectionState({ state: 'up', at: now - 1000 }, now)).toBe('up')
  expect(connectionState({ state: 'down', at: now - CONNECTION_STALE_MS }, now)).toBe('none')
  expect(connectionState({ state: 'down', at: now - CONNECTION_STALE_MS + 1 }, now)).toBe('down')
  expect(connectionState({ state: 'down', at: now + 10 * CONNECTION_STALE_MS }, now)).toBe('none')
  expect(connectionState(undefined, now)).toBe('none')
})

test('a status survives its text, and a text that is not a status reads as none', () => {
  expect(parseConnectionStatus(connectionStatusText({ state: 'down', at: 5 }))).toEqual({ state: 'down', at: 5 })
  for (const text of ['', 'not json', 'null', '{"state":"sideways","at":1}', '{"state":"up"}', '{"state":"up","at":"now"}'])
    expect(parseConnectionStatus(text)).toBeUndefined()
})

test('the error texts of a lost connection, an outage and an overload are found, and an ordinary failure is not one', () => {
  for (const text of [
    'API Error: Connection error. (ECONNRESET)',
    'fetch failed',
    'request timed out',
    'API Error: 529 {"type":"overloaded_error"}',
    '503 Service Unavailable',
    'getaddrinfo ENOTFOUND api.anthropic.com',
  ])
    expect(showsConnectionError(text)).toBe(true)
  expect(showsConnectionError('the agent ended without a result')).toBe(false)
  expect(showsConnectionError('expected 3 but got 4')).toBe(false)
})

test('a session ends offline only while the status says down, on a connection error or in silence', () => {
  const error = { error: 'API Error: Connection error' }
  expect(endedOffline('down', error)).toBe(true)
  expect(endedOffline('down', { silent: true })).toBe(true)
  expect(endedOffline('down', { error: 'the agent reported an error' })).toBe(false)
  expect(endedOffline('up', error)).toBe(false)
  expect(endedOffline('none', error)).toBe(false)
  expect(endedOffline('up', { silent: true })).toBe(false)
})

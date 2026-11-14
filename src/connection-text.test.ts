import { describe, expect, test } from 'bun:test'
import { isConnectionError, isStale, nextStatus, parseConnection } from './connection-text.ts'

describe('what a connection error looks like (#build-offline)', () => {
  test.each([
    'API Error: Unable to connect to API (ECONNRESET)',
    'getaddrinfo ENOTFOUND api.anthropic.com',
    'request to https://api.anthropic.com failed, reason: connect ETIMEDOUT',
    'fetch failed',
    'socket hang up',
    '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}',
    'API Error: 529 Overloaded',
    'API Error: 503 Service Unavailable',
    'Connection error.',
  ])('%s is a connection error', (text) => {
    expect(isConnectionError(text)).toBe(true)
  })

  test.each([
    '',
    undefined,
    'error TS2322: Type string is not assignable to type number',
    'exit 1',
    'the grader gave no verdict',
    'cancelled: no event for 60000ms',
  ])('%p is not', (text) => {
    expect(isConnectionError(text)).toBe(false)
  })
})

describe('the status after a probe', () => {
  const up = { up: true }
  const down = { up: false, reason: 'ENOTFOUND' }

  test('the first probe starts the status', () => {
    expect(nextStatus(undefined, up, '2026-11-14T10:00:00.000Z')).toEqual({
      up: true,
      since: '2026-11-14T10:00:00.000Z',
      checkedAt: '2026-11-14T10:00:00.000Z',
    })
  })

  test('a probe with the same answer keeps since and moves checkedAt', () => {
    const a = nextStatus(undefined, down, '2026-11-14T10:00:00.000Z')
    expect(nextStatus(a, down, '2026-11-14T10:00:05.000Z')).toEqual({
      up: false,
      since: '2026-11-14T10:00:00.000Z',
      checkedAt: '2026-11-14T10:00:05.000Z',
      reason: 'ENOTFOUND',
    })
  })

  test('a flip moves since, and an up status carries no reason', () => {
    const a = nextStatus(undefined, down, '2026-11-14T10:00:00.000Z')
    const b = nextStatus(a, up, '2026-11-14T10:00:05.000Z')
    expect(b).toEqual({ up: true, since: '2026-11-14T10:00:05.000Z', checkedAt: '2026-11-14T10:00:05.000Z' })
  })
})

describe('a status with no writer', () => {
  const c = { up: false, since: '2026-11-14T10:00:00.000Z', checkedAt: '2026-11-14T10:00:00.000Z' }

  test('is stale after the maximum age, and not before', () => {
    expect(isStale(c, Date.parse(c.checkedAt) + 59_000, 60_000)).toBe(false)
    expect(isStale(c, Date.parse(c.checkedAt) + 61_000, 60_000)).toBe(true)
  })

  test('is stale when the time cannot be read', () => {
    expect(isStale({ ...c, checkedAt: 'not a time' }, Date.now(), 60_000)).toBe(true)
  })
})

describe('reading a status file', () => {
  test('a well-formed status reads back', () => {
    const c = { up: false, since: 's', checkedAt: 'c', reason: 'r' }
    expect(parseConnection(JSON.stringify(c))).toEqual(c)
  })

  test.each(['', 'not json', '{}', '{"up":"yes","since":"s","checkedAt":"c"}', 'null'])('%p is not a status', (text) => {
    expect(parseConnection(text)).toBeUndefined()
  })
})

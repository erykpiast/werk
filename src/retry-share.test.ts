// #chat-crash-retry-success: the share of finished retries that ended in a reply.
import { describe, expect, test } from 'bun:test'
import { parseRetries, retryShare, retryVerdict, thresholdOf, windowOf, type RetryRecord } from './retry-share.ts'

const NOW = Date.parse('2026-11-08T12:00:00Z')
const DAY = 86_400_000
const at = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString()
const rec = (outcome: RetryRecord['outcome'], daysAgo = 1, convo = 'main'): RetryRecord => ({ convo, at: at(daysAgo), outcome })
const many = (reply: number, failure: number, daysAgo = 1) => [
  ...Array.from({ length: reply }, () => rec('reply', daysAgo)),
  ...Array.from({ length: failure }, () => rec('failure', daysAgo)),
]

describe('retryShare', () => {
  test('is the retries that ended in a reply over the finished retries: 3 of 24', () => {
    expect(retryShare(many(3, 21))).toEqual({ reply: 3, finished: 24, share: 3 / 24 })
  })

  test('counts every conversation together', () => {
    const records = [rec('reply', 1, 'a'), rec('failure', 1, 'b'), rec('failure', 1, 'c'), rec('reply', 1, 'c')]
    expect(retryShare(records)).toEqual({ reply: 2, finished: 4, share: 0.5 })
  })

  test('has no share when no retry finished', () => {
    expect(retryShare([])).toEqual({ reply: 0, finished: 0, share: null })
  })

  test('leaves out a retry that started before the window', () => {
    const records = [...many(1, 0, 40), ...many(0, 1, 5)]
    expect(retryShare(records, NOW - 30 * DAY)).toEqual({ reply: 0, finished: 1, share: 0 })
  })
})

describe('parseRetries', () => {
  test('reads one record for each line and skips a line that is half written or unknown', () => {
    const text = [
      JSON.stringify(rec('reply')),
      '',
      '{"convo":"main","at":"2026-11',
      JSON.stringify({ convo: 'main', at: at(1), outcome: 'running' }),
      JSON.stringify({ convo: 7, at: at(1), outcome: 'reply' }),
      'null',
      JSON.stringify(rec('failure', 2, 'x')),
    ].join('\n')
    expect(parseRetries(text)).toEqual([rec('reply'), rec('failure', 2, 'x')])
  })
})

describe('the kill criterion text', () => {
  test('reads "< 20%" as 0.2 and a decimal percentage', () => {
    expect(thresholdOf('< 20%')).toBe(0.2)
    expect(thresholdOf(' <12.5 % ')).toBe(0.125)
  })

  test('refuses a threshold that is not a share below a percentage', () => {
    expect(thresholdOf('> 20%')).toBeNull()
    expect(thresholdOf('20')).toBeNull()
    expect(thresholdOf(undefined)).toBeNull()
  })

  test('reads "30d" as thirty days in milliseconds', () => {
    expect(windowOf('30d')).toBe(30 * DAY)
    expect(windowOf('2 weeks')).toBeNull()
    expect(windowOf(undefined)).toBeNull()
  })
})

describe('retryVerdict', () => {
  const criterion = { threshold: '< 20%', window: '30d', minSample: 20 }

  test('fires when the share in the window is under the threshold with enough retries', () => {
    expect(retryVerdict(many(3, 21), criterion, NOW)).toEqual({ reply: 3, finished: 24, share: 3 / 24, state: 'fired' })
  })

  test('stays monitored when the share is at or over the threshold', () => {
    expect(retryVerdict(many(5, 15), criterion, NOW).state).toBe('monitored')
  })

  test('stays monitored under the minimum sample, however low the share', () => {
    expect(retryVerdict(many(0, 19), criterion, NOW)).toMatchObject({ finished: 19, share: 0, state: 'monitored' })
  })

  test('counts only the window: old failures do not fire it', () => {
    const records = [...many(0, 30, 45), ...many(10, 10, 2)]
    expect(retryVerdict(records, criterion, NOW)).toMatchObject({ finished: 20, share: 0.5, state: 'monitored' })
  })

  test('needs one retry when the criterion names no minimum sample', () => {
    expect(retryVerdict(many(0, 1), { threshold: '< 20%', window: '30d' }, NOW).state).toBe('fired')
  })

  test('is unmonitored, with the share, when the threshold or window cannot be read', () => {
    expect(retryVerdict(many(1, 1), { threshold: 'low', window: '30d' }, NOW)).toMatchObject({ share: 0.5, state: 'unmonitored' })
    expect(retryVerdict(many(1, 1), { threshold: '< 20%', window: 'a month' }, NOW)).toMatchObject({ share: 0.5, state: 'unmonitored' })
  })
})

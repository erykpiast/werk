import { describe, expect, test } from 'bun:test'
import { redact, redactedJson } from './journal-redact.ts'

// The key forms are built at run time, so no file of the repository holds one.
const key = (head: string, n: number) => head + 'a1B2'.repeat(n).slice(0, n)

describe('what the journal removes before it writes (#prin-log)', () => {
  test('each known key form is cut out of free text', () => {
    const keys = [
      key('sk-ant-', 40),
      key('sk-', 48),
      key('ghp_', 36),
      key('github_pat_', 60),
      'AKIA' + 'ABCD1234EFGH5678',
      key('xoxb-', 24),
      key('AIza', 35),
      key('ya29.', 40),
      key('sk_live_', 24),
      `${key('eyJ', 20)}.${key('eyJ', 20)}.${key('', 20)}`,
    ]
    for (const k of keys) expect(redact(`before ${k} after`)).toBe('before [redacted] after')
  })

  test('a private key is cut out, also one with no end line', () => {
    const begin = '-----BEGIN RSA PRIVATE KEY-----'
    expect(redact(`x\n${begin}\nMIIE\n-----END RSA PRIVATE KEY-----\ny`)).toBe('x\n[redacted]\ny')
    expect(redact(`x\n${begin}\nMIIE`)).toBe('x\n[redacted]')
  })

  test('a value after its name keeps the name', () => {
    expect(redact(`Authorization: Bearer ${key('', 32)}`)).toBe('Authorization: Bearer [redacted]')
    expect(redact(`Basic ${key('', 24)}`)).toBe('Basic [redacted]')
    expect(redact('https://eryk:hunter22@example.com/x')).toBe('https://eryk:[redacted]@example.com/x')
    expect(redact('/api/live?token=abc123&x=1')).toBe('/api/live?token=[redacted]&x=1')
    expect(redact('LINEAR_API_KEY=lin_0123456789\nHOME=/x')).toBe('LINEAR_API_KEY=[redacted]\nHOME=/x')
  })

  test('encoded bytes stay whole, and plain text stays as it is', () => {
    const image = 'AKIAABCD1234EFGH5678'.repeat(40)
    expect(redact(image)).toBe(image)
    expect(redact('a task-list of 3 tokens')).toBe('a task-list of 3 tokens')
  })

  test('a field with a secret name is hidden, a token count is not', () => {
    const line = JSON.parse(redactedJson({ token: 'abc', apiKey: 'abc', password: 'abc', tokens: { input: 3 }, note: 'abc' }))
    expect(line).toEqual({ token: '[redacted]', apiKey: '[redacted]', password: '[redacted]', tokens: { input: 3 }, note: 'abc' })
  })

  test('an error keeps its message and its stack, and a value with no JSON form is said', () => {
    const line = JSON.parse(redactedJson({ error: new TypeError('broke'), big: 2n ** 64n }))
    expect(line.error.name).toBe('TypeError')
    expect(line.error.message).toBe('broke')
    expect(line.error.stack).toContain('broke')
    expect(line.big).toBe('18446744073709551616')
    expect(redactedJson(undefined)).toBe('null')
  })
})

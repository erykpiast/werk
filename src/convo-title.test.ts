import { describe, expect, test } from 'bun:test'
import { cleanTitle, titlePrompt } from './convo-title.ts'

describe('cleanTitle', () => {
  test('keeps a plain title', () => {
    expect(cleanTitle('build stalls at plan')).toBe('build stalls at plan')
  })

  test('takes the first line, and drops quotes, a label and a full stop', () => {
    expect(cleanTitle('\nTitle: "Build stalls at plan."\nbecause of the gate')).toBe('Build stalls at plan')
  })

  test('cuts a long title to a length that fits a tab', () => {
    const out = cleanTitle('word '.repeat(40))
    expect(out?.length).toBe(60)
    expect(out?.endsWith('…')).toBe(true)
  })

  test('gives null for an answer with nothing in it', () => {
    expect(cleanTitle('')).toBeNull()
    expect(cleanTitle('  \n "" ')).toBeNull()
  })
})

describe('titlePrompt', () => {
  test('holds the first message and the reply', () => {
    const p = titlePrompt('why does it stall?', 'the gate waits')
    expect(p).toContain('First message:\nwhy does it stall?')
    expect(p).toContain('Reply:\nthe gate waits')
  })

  test('cuts a pasted file before it goes in', () => {
    expect(titlePrompt('x'.repeat(5000), 'ok').length).toBeLessThan(2000)
  })
})

import { describe, expect, test } from 'bun:test'
import { blockQuote, fenced, quotedLines, unquoted } from './quoted.ts'

const marks = (text: string) =>
  quotedLines(text.split('\n'))
    .map((q) => (q ? 'q' : '.'))
    .join('')

describe('quotedLines', () => {
  test('a fenced block is quoted, with any label, either fence and any indentation', () => {
    expect(marks('a\n```\nb\n```\nc')).toBe('.qqq.')
    expect(marks('```stack\nb\n```')).toBe('qqq')
    expect(marks('~~~ text\nb\n~~~')).toBe('qqq')
    expect(marks('- item:\n\n      ```\n      b\n      ```')).toBe('..qqq')
    expect(marks('```\r\nb\r\n```\r')).toBe('qqq')
  })

  test('a fence closes only on the same character, at least as long, with nothing after it', () => {
    expect(marks('````\n```\n````\nc')).toBe('qqq.')
    expect(marks('```\n~~~\n```ts\n```\nc')).toBe('qqqq.')
  })

  test('a fence that no line closes quotes nothing, and a later block is still found', () => {
    expect(marks('```\na\nb')).toBe('...')
    expect(marks('~~~\na\n```\nb\n```')).toBe('..qqq')
  })

  test('backticks after a fence make inline code', () => {
    expect(marks('```x``` is code\na\n```')).toBe('...')
  })

  test('a block quote line is quoted', () => {
    expect(marks('a\n> b\n  > c\nd -> e')).toBe('.qq.')
  })

  test('the unquoted text keeps the line numbers', () => {
    expect(unquoted('a\n```\nb\n```\n> c\nd')).toBe('a\n\n\n\n\nd')
  })
})

describe('writing a quote', () => {
  test('a fenced block holds a text that holds fences', () => {
    const text = 'x\n```\ny\n````\nz'
    const block = fenced(text)
    expect(block).toBe(`\`\`\`\`\`\n${text}\n\`\`\`\`\``)
    expect(quotedLines(block.split('\n')).every(Boolean)).toBe(true)
    expect(fenced('plain')).toBe('```\nplain\n```')
  })

  test('a block quote holds each line, the empty one too', () => {
    expect(blockQuote('a\n\nb', '  ')).toBe('  > a\n  > \n  > b')
  })
})

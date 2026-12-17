import { expect, test } from 'bun:test'
import { mergeAddOnly } from './addonly.ts'

test('two sides that each add a line to the same list keep both lines', () => {
  expect(mergeAddOnly('a\nb\n', 'a\nb\nx\n', 'a\nb\ny\n')).toBe('a\nb\nx\ny\n')
})

test('lines added in different places of the file are all kept in place', () => {
  expect(mergeAddOnly('a\nb\nc\n', 'z\na\nb\nc\n', 'a\nb\nq\nc\n')).toBe('z\na\nb\nq\nc\n')
})

test('the same lines added by both sides in one place are kept once', () => {
  expect(mergeAddOnly('a\n', 'a\nx\n', 'a\nx\n')).toBe('a\nx\n')
})

test('a side that changed a base line leaves a real conflict', () => {
  expect(mergeAddOnly('a\nb\n', 'a\nB\n', 'a\nb\ny\n')).toBeUndefined()
})

test('a side that removed a base line leaves a real conflict', () => {
  expect(mergeAddOnly('a\nb\n', 'a\n', 'a\nb\ny\n')).toBeUndefined()
})

test('a side that moved a base line leaves a real conflict', () => {
  expect(mergeAddOnly('a\nb\n', 'b\na\n', 'a\nb\ny\n')).toBeUndefined()
})

test('an empty base takes the lines of both sides', () => {
  expect(mergeAddOnly('', 'x\n', 'y\n')).toBe('x\ny\n')
})

test('a last line with no newline does not join the line after it', () => {
  expect(mergeAddOnly('a\n', 'a\nx', 'a\ny\n')).toBe('a\nx\ny\n')
})

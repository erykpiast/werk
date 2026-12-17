import { expect, test } from 'bun:test'
import { Refusal } from '../refusal.ts'
import { maybeText, normalizeId, requireId, text } from './shared.ts'

test('an id loses one leading hash sign and nothing else', () => {
  expect(normalizeId('#x')).toBe('x')
  expect(normalizeId('x')).toBe('x')
  expect(normalizeId('##x')).toBe('#x')
  expect(normalizeId(undefined)).toBe('')
})

test('a call that needs an id and has none is refused', () => {
  expect(requireId('#a', 'a link')).toBe('a')
  expect(() => requireId('#', 'a link')).toThrow(Refusal)
  expect(() => requireId(undefined, 'a link')).toThrow('a link needs an id')
})

test('a text field keeps its text as written, hash sign included', () => {
  expect(text('#hash')).toBe('#hash')
  expect(text(3)).toBe('')
  expect(maybeText('a')).toBe('a')
  expect(maybeText(undefined)).toBeUndefined()
})

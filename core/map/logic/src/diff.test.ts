import { expect, test } from 'bun:test'
import { bodyDiff, diffSegments, inlineDiff } from './diff.ts'

test('equal texts print as they are, and an empty side is all added or all removed', () => {
  expect(inlineDiff('same', 'same')).toBe('same')
  expect(inlineDiff('', 'new')).toBe('{+new+}')
  expect(inlineDiff('old', '')).toBe('[-old-]')
})

test('a changed word is struck and marked, and the words around it stay plain', () => {
  expect(inlineDiff('we charge per seat', 'we charge per user')).toBe('we charge per [-seat-]{+user+}')
  expect(inlineDiff('a b c', 'a c')).toBe('a [-b -]c')
  expect(inlineDiff('a c', 'a b c')).toBe('a {+b +}c')
})

test('a changed run of words is one span, with the space between its words inside it', () => {
  expect(inlineDiff('keep one two end', 'keep three four end')).toBe('keep [-one two -]{+three four +}end')
})

test('a body diff goes block by block with a blank line between', () => {
  expect(
    bodyDiff([
      { kind: 'kept', text: 'one' },
      { kind: 'elaborated', old: 'two', new: 'two more' },
      { kind: 'removed', old: 'three' },
      { kind: 'added', new: 'four' },
    ]),
  ).toBe('one\n\ntwo{+ more+}\n\n[-three-]\n\n{+four+}')
})

test('a rewrite that shares less than half of its words is one struck text and the new text', () => {
  expect(diffSegments('alpha beta gamma delta', 'one two three delta', { rewrite: true })).toEqual([
    { kind: 'del', text: 'alpha beta gamma delta' },
    { kind: 'add', text: 'one two three delta' },
  ])
  expect(diffSegments('a b c d', 'a b c e', { rewrite: true })).toEqual([
    { kind: 'same', text: 'a b c ' },
    { kind: 'del', text: 'd' },
    { kind: 'add', text: 'e' },
  ])
})

test('segments of equal and empty texts', () => {
  expect(diffSegments('', '')).toEqual([])
  expect(diffSegments('same', 'same')).toEqual([{ kind: 'same', text: 'same' }])
  expect(diffSegments('', 'new')).toEqual([{ kind: 'add', text: 'new' }])
  expect(diffSegments('old', '')).toEqual([{ kind: 'del', text: 'old' }])
})

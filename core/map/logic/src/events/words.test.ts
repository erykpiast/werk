import { expect, test } from 'bun:test'
import { changeRefusal } from './words.ts'
import { accept, add, fold } from './testkit.ts'

test('the words of a real open card may change, and so may its settings', () => {
  const map = fold(add('x'), accept('x'))
  expect(changeRefusal(map, 'x', 'words')).toBeUndefined()
  expect(changeRefusal(map, 'x', 'settings')).toBeUndefined()
})

test('a ghost refuses a change of words and tells the one who called to discard it, but takes a setting', () => {
  const map = fold(add('x'))
  expect(changeRefusal(map, 'x', 'words')).toContain('discard it with werk discard x, then propose it again')
  expect(changeRefusal(map, 'x', 'settings')).toBeUndefined()
})

test('a decided card refuses both, and names the proposal', () => {
  const map = fold()
  expect(changeRefusal(map, 'what', 'words')).toContain('a change to it is a proposal that the person accepts')
  expect(changeRefusal(map, 'what', 'settings')).toContain('frozen')
})

test('a node the map lacks, and an option or a source, refuse', () => {
  const map = fold(add('o', { kind: 'option', parent: null }), add('s', { kind: 'source', parent: null }))
  expect(changeRefusal(map, 'nope', 'words')).toBe('no node #nope in the map')
  expect(changeRefusal(map, 'o', 'settings')).toContain('an option')
  expect(changeRefusal(map, 's', 'words')).toContain('a source')
})

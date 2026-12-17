import { expect, test } from 'bun:test'
import type { IndexNode } from '@werk/wire'
import { MAX_RESULTS, searchNodes } from './search.ts'

/** An id query: a # and the id, built so that a hex-looking id is not read as a colour. */
const hash = (id: string) => `#${id}`

const node = (id: string, fields: Partial<IndexNode> = {}): IndexNode => ({
  id,
  kind: 'card',
  title: id.toUpperCase(),
  reason: '',
  status: 'decided',
  stale: false,
  postponed: false,
  parent: null,
  ...fields,
})

test('a query that starts with # lists the exact id first, then ids that start with it, then ids that contain it', () => {
  const nodes = [node('x-abc-y'), node('abcd'), node('abc:opt0'), node('abc'), node('other')]
  expect(searchNodes(nodes, hash('abc')).map((found) => found.id)).toEqual(['abc', 'abcd', 'abc:opt0', 'x-abc-y'])
})

test('a query with # matches ids only and ignores case', () => {
  const nodes = [node('a', { title: 'mentions zzz', reason: 'zzz' }), node('Zzz-card')]
  expect(searchNodes(nodes, hash('ZZZ')).map((found) => found.id)).toEqual(['Zzz-card'])
  expect(searchNodes(nodes, '#')).toEqual([])
})

test('words match the id, the title and the reason, in map order, and ignore case', () => {
  const nodes = [
    node('first', { title: 'Retry Payment' }),
    node('second', { reason: 'we RETRY twice' }),
    node('retry-id'),
    node('none', { title: 'nothing' }),
  ]
  expect(searchNodes(nodes, ' retry ').map((found) => found.id)).toEqual(['first', 'second', 'retry-id'])
})

test('an option, a source and an excerpt are found by their reason, finding and words', () => {
  const nodes = [
    node('a:opt0', { kind: 'option', reason: 'lost because slow' }),
    node('src', { kind: 'source', reason: 'a measured finding' }),
    node('a:ex1', { kind: 'excerpt', title: 'the quoted words' }),
  ]
  expect(searchNodes(nodes, 'slow').map((found) => found.id)).toEqual(['a:opt0'])
  expect(searchNodes(nodes, 'finding').map((found) => found.id)).toEqual(['src'])
  expect(searchNodes(nodes, 'quoted').map((found) => found.id)).toEqual(['a:ex1'])
})

test('an empty query finds nothing, and at most twelve rows come back', () => {
  const nodes = Array.from({ length: 30 }, (_, index) => node(`card-${index}`))
  expect(searchNodes(nodes, '  ')).toEqual([])
  expect(searchNodes(nodes, 'card')).toHaveLength(MAX_RESULTS)
  expect(searchNodes(nodes, hash('card'))).toHaveLength(MAX_RESULTS)
  expect(searchNodes(nodes, 'card')[0]?.id).toBe('card-0')
})

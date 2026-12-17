import { expect, test } from 'bun:test'
import { foldBoard } from './fold.ts'
import { resolveTicket } from './resolve.ts'

const at = 'x'
const board = (archived: string[]) =>
  foldBoard([
    ...['a/04', 'b/04', 'a/05'].map((id) => ({ type: 'board:planned', at, actor: 'a', id, title: id, blockedBy: [] })),
    ...archived.map((id) => ({ type: 'board:archived', at, actor: 'a', id, reason: 'r' })),
  ])

test('a full id names a ticket on the board', () => {
  expect(resolveTicket(board([]), 'a/04')).toEqual({ ok: true, id: 'a/04' })
  expect(resolveTicket(board([]), 'a/09')).toMatchObject({ ok: false })
})

test('a number names the one archived ticket that ends in it', () => {
  expect(resolveTicket(board(['a/05']), '5', { byNumber: true })).toEqual({ ok: true, id: 'a/05' })
  expect(resolveTicket(board(['a/05']), '05', { byNumber: true })).toEqual({ ok: true, id: 'a/05' })
})

test('a number that fits two archived tickets is refused, and so is one that fits none', () => {
  const two = resolveTicket(board(['a/04', 'b/04']), '4', { byNumber: true })
  expect(two).toMatchObject({ ok: false, error: expect.stringContaining('more than one') })
  expect(resolveTicket(board(['a/04']), '5', { byNumber: true })).toMatchObject({ ok: false })
})

test('a number alone is refused when the call does not take numbers, and so is a word', () => {
  expect(resolveTicket(board(['a/05']), '5')).toMatchObject({ ok: false })
  expect(resolveTicket(board([]), 'nope', { byNumber: true })).toMatchObject({ ok: false })
})

import { expect, test } from 'bun:test'
import type { Ticket } from '@werk/board'
import { DIED_CLASS, deadBuilds, readSession } from './died.ts'

const ticket = (fields: Partial<Ticket>): Ticket =>
  ({ id: 'w/01', column: 'building', passes: 2, session: { id: 'run-1.w-01.b2.p3', pid: 4242, log: 'l' }, ...fields }) as Ticket

const obligation = () => 'build-w-01-1'

test('a session id names its run, build and pass', () => {
  expect(readSession('w/01', 'run-1.w-01.b2.p3')).toEqual({ run: 'run-1', build: 2, pass: 3 })
  expect(readSession('w/01', 'other')).toBeUndefined()
})

test('a building ticket whose session process is gone is a dead build with the events that end it', () => {
  const [dead] = deadBuilds([ticket({})], () => false, obligation)
  expect(dead).toMatchObject({ ticket: 'w/01', run: 'run-1', pass: 3 })
  expect(dead?.events).toEqual([
    { type: 'board:pass-ended', id: 'w/01', pass: 3, result: 'red', class: DIED_CLASS, cost: 0, wallMs: 0 },
    { type: 'board:session-ended', id: 'w/01', session: 'run-1.w-01.b2.p3' },
    expect.objectContaining({ type: 'board:build-died', id: 'w/01', pass: 3, obligation: 'build-w-01-1' }),
  ])
})

test('a build whose process is alive is left alone', () => {
  expect(deadBuilds([ticket({})], (pid) => pid === 4242, obligation)).toEqual([])
})

test('a ticket with no open session, or not building, or that a stop settles, is no dead build', () => {
  expect(deadBuilds([ticket({ session: undefined })], () => false, obligation)).toEqual([])
  expect(deadBuilds([ticket({ column: 'ready' })], () => false, obligation)).toEqual([])
  expect(
    deadBuilds(
      [ticket({})],
      () => false,
      obligation,
      () => true,
    ),
  ).toEqual([])
})

test('a session id that names no pass falls back to the pass after the last one', () => {
  const [dead] = deadBuilds(
    [ticket({ session: { id: 'odd', pid: 1, log: 'l' } })],
    () => false,
    () => undefined,
  )
  expect(dead?.pass).toBe(3)
  expect(dead?.run).toBeUndefined()
  expect(dead?.events[2]).not.toHaveProperty('obligation')
})

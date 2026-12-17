import { expect, test } from 'bun:test'
import type { Thread, ThreadTurn } from './chat-thread.ts'
import { completeOffer, mapOffer, threadOffer } from './map-offer.ts'

test('the Next line names an operation and the cards it works on', () => {
  expect(mapOffer('Done.\nNext: accept #x and #y.')).toEqual({ op: 'accept', ids: ['x', 'y'] })
  expect(mapOffer('Next: **accept** `#checkout-retry`')).toEqual({ op: 'accept', ids: ['checkout-retry'] })
  expect(mapOffer('Next: remove #a, #b, and #c, then say "go"')).toEqual({ op: 'remove', ids: ['a', 'b', 'c'] })
  expect(mapOffer('Next: Accept #opt:one & #two.')).toEqual({ op: 'accept', ids: ['opt:one', 'two'] })
  expect(mapOffer('Next: accept #x and #x')).toEqual({ op: 'accept', ids: ['x'] })
})

test('a message with no Next line, no card id or another operation offers nothing', () => {
  expect(mapOffer('accept #x')).toBeUndefined()
  expect(mapOffer('Next: say "merge it"')).toBeUndefined()
  expect(mapOffer('Next: accept the card')).toBeUndefined()
  expect(mapOffer('Next: accept #x\nand a last line')).toBeUndefined()
  expect(mapOffer('')).toBeUndefined()
})

const turn = (text: string | null, over: Partial<ThreadTurn> = {}): ThreadTurn => ({
  turn: 't1',
  message: 'hi',
  images: [],
  sending: false,
  started: true,
  blocks: text === null ? [] : [{ type: 'text', id: 'b', text, done: true, stored: false }],
  status: null,
  end: { ok: true, durationMs: 1, costUsd: 0 },
  ...over,
})
const thread = (...turns: ThreadTurn[]): Thread => ({ loaded: true, turns })

test('only the newest turn that ended well offers, and a later message ends the offer', () => {
  const offering = turn('Next: accept #x and #y.')
  expect(threadOffer(thread(offering))).toEqual({ op: 'accept', ids: ['x', 'y'], turn: 't1' })
  expect(threadOffer(thread(offering, turn('thanks', { turn: 't2' })))).toBeUndefined()
  expect(threadOffer(thread(turn('Next: accept #x', { end: null })))).toBeUndefined()
  expect(threadOffer(thread(turn('Next: accept #x', { end: { ok: false, durationMs: 1, costUsd: 0 } })))).toBeUndefined()
  expect(threadOffer(thread(turn(null)))).toBeUndefined()
  expect(threadOffer(thread())).toBeUndefined()
})

test('the answer goes out when the last named card is done, and a card that no offer names sends nothing', () => {
  const offer = { op: 'accept' as const, ids: ['x', 'y'], turn: 't1' }
  const first = completeOffer(undefined, offer, { op: 'accept', id: 'x' })
  expect(first).toEqual({ progress: { turn: 't1', done: ['x'] }, send: undefined })
  expect(completeOffer(first.progress, offer, { op: 'accept', id: 'y' })).toEqual({ progress: undefined, send: 'accepted #x, #y' })
  expect(completeOffer(first.progress, offer, { op: 'accept', id: 'z' })).toEqual({ progress: first.progress, send: undefined })
  expect(completeOffer(first.progress, offer, { op: 'remove', id: 'y' })).toEqual({ progress: first.progress, send: undefined })
  expect(completeOffer(undefined, undefined, { op: 'accept', id: 'x' })).toEqual({ progress: undefined, send: undefined })
})

test('the order of the clicks does not matter, an old offer leaves no progress behind, and a removal says removed', () => {
  const offer = { op: 'remove' as const, ids: ['a', 'b'], turn: 't2' }
  const stale = { turn: 't1', done: ['a'] }
  const first = completeOffer(stale, offer, { op: 'remove', id: 'b' })
  expect(first.progress).toEqual({ turn: 't2', done: ['b'] })
  expect(completeOffer(first.progress, offer, { op: 'remove', id: 'a' }).send).toBe('removed #a, #b')
  expect(completeOffer(undefined, { op: 'accept', ids: ['x'], turn: 't3' }, { op: 'accept', id: 'x' }).send).toBe('accepted #x')
})

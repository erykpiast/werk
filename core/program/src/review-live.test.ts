import { expect, test } from 'bun:test'
import { parseReviewRecord, reviewPrompt, underReview } from './review-live.ts'

const record = { cards: ['b', 'c'], pid: 7, at: '2026-01-01T00:00:00Z' }

test('a record is read back from its text, and any other text is no record', () => {
  expect(parseReviewRecord(JSON.stringify(record))).toEqual(record)
  expect(parseReviewRecord(undefined)).toBeUndefined()
  expect(parseReviewRecord('{not json')).toBeUndefined()
  expect(parseReviewRecord(JSON.stringify({ ...record, pid: 'x' }))).toBeUndefined()
  expect(parseReviewRecord(JSON.stringify({ ...record, cards: [1] }))).toBeUndefined()
  expect(parseReviewRecord(JSON.stringify({ ...record, cards: 'b' }))).toBeUndefined()
})

test('a card is under review only while it is in the list, its process is alive and it is still stale', () => {
  const alive = () => true
  expect([...underReview(record, alive, new Set(['b', 'c', 'd']))]).toEqual(['b', 'c'])
  expect([...underReview(record, alive, new Set(['c']))]).toEqual(['c'])
  expect([...underReview(record, () => false, new Set(['b']))]).toEqual([])
  expect([...underReview(undefined, alive, new Set(['b']))]).toEqual([])
})

test('the prompt names the changed card and every marked card, and says what to pass over', () => {
  const text = reviewPrompt('a', ['b', 'c'])
  expect(text).toContain('The amend of #a marked these cards stale: #b, #c.')
  expect(text).toContain('Never apply an amend')
  expect(text).toContain('paused mark')
  expect(reviewPrompt('a', ['b'])).toContain('marked this card stale: #b.')
})

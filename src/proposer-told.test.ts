// web/proposer-told.js decides which chat hears an accept, and when. A wrong rule sends a
// message to the wrong tab or none, and nothing throws, so it is pure code under the 90% gate.
import { describe, expect, test } from 'bun:test'
import { proposerTold } from '../web/proposer-told.js'

const T0 = '2026-12-17T10:00:00.000Z'
const T1 = '2026-12-17T10:05:00.000Z'
const p = (id: string, convo: string, at = T1) => ({ id, convo, at })

describe('proposerTold (#chat-proposer-told)', () => {
  test('the conversation that proposed a card hears it when nothing else of its is pending', () => {
    const out = proposerTold({ told: [p('x', 'T')], pending: [], held: {} })
    expect(out.send).toEqual([{ convo: 'T', ids: ['x'] }])
    expect(out.held).toEqual({})
  })

  test('an accept holds while a proposal of the same conversation is pending, then sends both', () => {
    const first = proposerTold({ told: [p('x', 'T')], pending: [p('y', 'T')], held: {} })
    expect(first.send).toEqual([])
    expect(first.held).toEqual({ T: ['x'] })
    const second = proposerTold({ told: [p('y', 'T')], pending: [], held: first.held })
    expect(second.send).toEqual([{ convo: 'T', ids: ['x', 'y'] }])
    expect(second.held).toEqual({})
  })

  test('a proposal of another conversation does not hold the message', () => {
    const out = proposerTold({ told: [p('x', 'T')], pending: [p('y', 'U')], held: {} })
    expect(out.send).toEqual([{ convo: 'T', ids: ['x'] }])
  })

  test("a proposal made before the person's last message still counts and still holds", () => {
    // The person typed between the proposals and the accepts: thirteen cards were held behind
    // one older amend, and its accept must still send them all.
    const old = p('old', 'T', T0)
    const first = proposerTold({ told: [p('x', 'T')], pending: [old], held: {} })
    expect(first.send).toEqual([])
    expect(first.held).toEqual({ T: ['x'] })
    const second = proposerTold({ told: [old], pending: [], held: first.held })
    expect(second.send).toEqual([{ convo: 'T', ids: ['x', 'old'] }])
  })

  test('one ✓ on cards of two conversations tells each of them', () => {
    const out = proposerTold({ told: [p('x', 'T'), p('y', 'U'), p('z', 'T')], pending: [], held: {} })
    expect(out.send).toEqual([
      { convo: 'T', ids: ['x', 'z'] },
      { convo: 'U', ids: ['y'] },
    ])
    expect(out.owned).toEqual({ T: ['x', 'z'], U: ['y'] })
  })

  test('a held card is listed once if it comes again', () => {
    const out = proposerTold({ told: [p('x', 'T')], pending: [], held: { T: ['x', 'w'] } })
    expect(out.send).toEqual([{ convo: 'T', ids: ['x', 'w'] }])
  })
})

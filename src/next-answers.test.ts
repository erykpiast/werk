// src/next-answers.ts counts the next-button measures. A wrong pairing gives a wrong share that
// still looks like a share, so it is pure code under the 90% gate.
import { describe, expect, test } from 'bun:test'
import { nextAnswers, sameReply } from './next-answers.ts'
import { nextOffers } from '../web/next-offers.js'

const line = (o: object) => JSON.stringify(o)
const log = (...rows: object[]) => rows.map(line).join('\n')

describe('nextAnswers (#chat-next-clicks, #chat-next-typed)', () => {
  test('a click, a typed offered reply and other typed text are three kinds of answer', () => {
    const text = log(
      { at: '2026-11-07T10:00:00.000Z', from: 'agent', text: 'Done.\n\nNext: reply "go, 1" or "go, 2".' },
      { at: '2026-11-07T10:01:00.000Z', from: 'you', text: 'go, 2', via: 'button' },
      { at: '2026-11-07T10:02:00.000Z', from: 'agent', text: 'Next: say "merge it"' },
      { at: '2026-11-07T10:03:00.000Z', from: 'you', text: '"Merge it."', via: 'typed' },
      { at: '2026-11-07T10:04:00.000Z', from: 'agent', text: 'Next: pick 1 or 2.' },
      { at: '2026-11-07T10:05:00.000Z', from: 'you', text: 'why option 2?', via: 'typed' },
    )
    expect(nextAnswers([{ convo: 'main', text }], nextOffers)).toEqual([
      {
        convo: 'main',
        at: '2026-11-07T10:00:00.000Z',
        line: 'Next: reply "go, 1" or "go, 2".',
        replies: ['go, 1', 'go, 2'],
        answer: { at: '2026-11-07T10:01:00.000Z', text: 'go, 2', kind: 'click' },
      },
      {
        convo: 'main',
        at: '2026-11-07T10:02:00.000Z',
        line: 'Next: say "merge it"',
        replies: ['merge it'],
        answer: { at: '2026-11-07T10:03:00.000Z', text: '"Merge it."', kind: 'offered' },
      },
      {
        convo: 'main',
        at: '2026-11-07T10:04:00.000Z',
        line: 'Next: pick 1 or 2.',
        replies: ['1', '2'],
        answer: { at: '2026-11-07T10:05:00.000Z', text: 'why option 2?', kind: 'other' },
      },
    ])
  })

  test('offers before one answer join into one offer, and the last one stays open', () => {
    const text = log(
      { at: '2026-11-07T09:00:00.000Z', from: 'you', text: 'hi' },
      { at: '2026-11-07T09:01:00.000Z', from: 'agent', text: 'Next: say "a"' },
      { at: '2026-11-07T09:02:00.000Z', from: 'agent', text: 'More.' },
      { at: '2026-11-07T09:03:00.000Z', from: 'agent', text: 'Next: say "b" or "a"' },
      { at: '2026-11-07T09:04:00.000Z', from: 'you', text: 'a', via: 'typed' },
      { at: '2026-11-07T09:05:00.000Z', from: 'agent', text: 'Next: say "c"' },
    )
    const [first, second] = nextAnswers([{ convo: 'x', text }], nextOffers)
    expect(first).toMatchObject({ at: '2026-11-07T09:01:00.000Z', line: 'Next: say "b" or "a"', replies: ['a', 'b'] })
    expect(first.answer?.kind).toBe('offered')
    expect(second).toEqual({ convo: 'x', at: '2026-11-07T09:05:00.000Z', line: 'Next: say "c"', replies: ['c'] })
  })

  test('offers of every conversation come out in time order, and a cut-off line is skipped', () => {
    const a = log({ at: '2026-11-07T12:00:00.000Z', from: 'agent', text: 'Next: say "late"' })
    const b = [line({ at: '2026-11-07T11:00:00.000Z', from: 'agent', text: 'Next: say "early"' }), '{"at":"cut off', ''].join('\n')
    expect(
      nextAnswers(
        [
          { convo: 'a', text: a },
          { convo: 'b', text: b },
        ],
        nextOffers,
      ).map((o) => o.convo),
    ).toEqual(['b', 'a'])
  })

  test('a long typed answer is cut, and a line with no time or text still pairs', () => {
    const long = 'x'.repeat(400)
    const text = log({ from: 'agent', text: 'Next: say "go"' }, { from: 'you', text: long, via: 'typed' })
    const [offer] = nextAnswers([{ convo: 'm', text }], nextOffers)
    expect(offer.at).toBe('')
    expect(offer.answer?.text).toBe(`${'x'.repeat(300)}…`)
    expect(offer.answer?.kind).toBe('other')
    expect(nextAnswers([{ convo: 'm', text: log({ from: 'you' }, { from: 'agent' }) }], nextOffers)).toEqual([])
  })
})

describe('an answer with no record of how it was sent', () => {
  test('leaves its offer out, because a click and typing look the same there', () => {
    const text = log(
      { at: '2026-11-06T10:00:00.000Z', from: 'agent', text: 'Next: say "go"' },
      { at: '2026-11-06T10:01:00.000Z', from: 'you', text: 'go' },
      { at: '2026-11-07T10:00:00.000Z', from: 'agent', text: 'Next: say "go"' },
      { at: '2026-11-07T10:01:00.000Z', from: 'you', text: 'go', via: 'button' },
    )
    expect(nextAnswers([{ convo: 'm', text }], nextOffers).map((o) => o.at)).toEqual(['2026-11-07T10:00:00.000Z'])
  })
})

describe('sameReply', () => {
  test('ignores case, quotes, bold, end punctuation and extra spaces', () => {
    expect(sameReply('Go, 1.', 'go, 1')).toBe(true)
    expect(sameReply('**“merge  it”**!', 'merge it')).toBe(true)
    expect(sameReply('go 1', 'go, 1')).toBe(false)
    expect(sameReply('  ', '')).toBe(false)
  })
})

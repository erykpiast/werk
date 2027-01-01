import { describe, expect, test } from 'bun:test'
import {
  cardFile,
  groupPrompt,
  isDecidedCard,
  judgePrompt,
  lastGreen,
  OUTPUT_TAIL,
  parseCauses,
  parseJudgedStore,
  parseRuling,
  quoteIn,
  repairDue,
} from './step-judge-text.ts'
import type { GraphNode } from './types.ts'

const card = {
  id: 'tabs',
  title: 'The Map tab opens the last card',
  why: 'A person goes back to where they were.',
  body: 'The Map tab opens the card\nthat the person read **last**. It never opens `the home`.',
} as GraphNode
const cardOf = (id: string) => (id === 'tabs' ? card : undefined)

describe('the quote check (#val-heldout-own-leaves)', () => {
  test('finds words of the title, why or body, past line breaks, marks and quotation marks', () => {
    for (const q of [
      'The Map tab opens the last card',
      'A person goes back to where they were.',
      '"opens the card that the person read last."',
      'It never opens the home.',
    ])
      expect(quoteIn(card, q)).toBe(true)
  })

  test('refuses words that are not there, and a quote too short to rule anything out', () => {
    expect(quoteIn(card, 'The Map tab opens the home screen')).toBe(false)
    expect(quoteIn(card, 'the card')).toBe(false)
    expect(quoteIn({ title: 'A title long enough to quote' }, '')).toBe(false)
  })
})

test('a judge reads each decided card from a file named by its id', () => {
  const decided = { ...card, kind: 'card', status: 'decided' } as GraphNode
  expect(isDecidedCard(decided)).toBe(true)
  for (const n of [{ status: 'open' }, { proposed: true }, { kind: 'option' }])
    expect(isDecidedCard({ ...decided, ...n } as GraphNode)).toBe(false)
  expect(cardFile(decided)).toEqual({
    name: 'tabs.md',
    text: expect.stringContaining('### #tabs — The Map tab opens the last card\nwhy: '),
  })
})

describe('the ruling', () => {
  const parse = (o: object) => parseRuling(JSON.stringify(o), cardOf)

  test('takes a wrong step only with a decided card and a quote of it', () => {
    expect(parse({ verdict: 'step', why: 'w', card: '#tabs', quote: 'It never opens the home.' })).toEqual({
      verdict: 'step',
      why: 'w',
      card: 'tabs',
      quote: 'It never opens the home.',
    })
    expect(parse({ verdict: 'step', why: 'w' })).toEqual({ refused: '"step" names no decided card', why: 'w' })
    expect(parse({ verdict: 'step', why: 'w', card: 'gone' })).toEqual({ refused: '"step" names no decided card: #gone is none', why: 'w' })
    expect(parse({ verdict: 'step', why: 'w', card: 'tabs', quote: 'The Map tab opens the home' })).toEqual({
      refused: 'the quote is not in #tabs',
      why: 'w',
    })
  })

  test('takes a question with its answers', () => {
    expect(parse({ verdict: 'question', why: 'w', question: 'Which?', options: [{ label: 'a', why: 'x' }, { why: 'none' }] })).toEqual({
      verdict: 'question',
      why: 'w',
      question: 'Which?',
      options: [{ label: 'a', why: 'x' }],
    })
    expect(parse({ verdict: 'question', why: 'w' })).toEqual({ refused: '"question" gives no question', why: 'w' })
  })

  test('takes a pick of the judge with no card and no quote, for a product or a step', () => {
    const pick = {
      question: 'Which?',
      rule: 'The home opens.',
      options: [
        { label: 'home', why: 'x' },
        { label: 'last', why: 'y' },
      ],
      chosen: 'home',
    }
    for (const verdict of ['product', 'step'] as const)
      expect(parse({ verdict, why: 'w', pick })).toEqual({ verdict, why: 'w', pick: { ...pick, chosenIndex: 0 } })
    for (const verdict of ['test', 'environment'])
      expect(parse({ verdict, why: 'w', pick })).toEqual({ refused: '"pick" goes with "product" or "step" only', why: 'w' })
    for (const bad of [
      { ...pick, rule: '' },
      { ...pick, chosen: '' },
      { ...pick, options: [{ label: 'home' }] },
    ])
      expect(parse({ verdict: 'step', why: 'w', pick: bad })).toEqual({
        refused: '"pick" needs a question, a rule, two options and a chosen one',
        why: 'w',
      })
  })

  test('takes an empty pick as none', () => {
    const empty = { question: '', rule: '', options: [], chosen: '' }
    expect(parse({ verdict: 'product', why: 'w', pick: empty })).toEqual({ verdict: 'product', why: 'w' })
    expect(parse({ verdict: 'step', why: 'w', pick: empty })).toEqual({ refused: '"step" names no decided card', why: 'w' })
  })

  test('takes the other verdicts as they are, from a fence or from prose', () => {
    for (const verdict of ['product', 'test', 'environment'] as const) expect(parse({ verdict })).toEqual({ verdict, why: '' })
    expect(parseRuling('Here:\n```json\n{"verdict": "product", "why": "y"}\n```', cardOf)).toEqual({ verdict: 'product', why: 'y' })
    expect(parseRuling('So {"verdict": "test", "why": "y"} it is', cardOf)).toEqual({ verdict: 'test', why: 'y' })
  })

  test('refuses an answer with no verdict', () => {
    for (const t of ['no json', '{"verdict": "code"}', '[]'])
      expect(parseRuling(t, cardOf)).toEqual({ refused: 'the answer named no verdict', why: '' })
  })
})

describe('the judge prompt', () => {
  const brief = { name: '01.1 a', text: 'Given a\nThen b', output: 'OUT', cards: [card], cardsDir: '/tmp/cards' }

  test('holds the step, the output, the cards, the report and where to find other cards', () => {
    const p = judgePrompt({ ...brief, report: 'THE REPORT', since: 'abc123 a commit' })
    for (const part of ['01.1 a', 'Given a\nThen b', 'OUT', '#tabs', 'THE REPORT', 'abc123 a commit', '/tmp/cards'])
      expect(p).toContain(part)
    for (const v of ['"product"', '"step"', '"question"', '"test"', '"environment"']) expect(p).toContain(v)
  })

  test('keeps the end of a long output, and says what it lacks', () => {
    const p = judgePrompt({ ...brief, output: `HEAD${'x'.repeat(OUTPUT_TAIL)}THE-END` })
    expect(p).toContain('THE-END')
    expect(p).not.toContain('HEAD')
    expect(p).toContain("## The builder's report\n\n(none)")
    expect(p).not.toContain('green before')
    expect(p).not.toContain('Decided in this run')
    expect(judgePrompt({ ...brief, decisions: ['The home opens.'] })).toContain(
      '## Decided in this run, on no card yet\n\n- The home opens.\n',
    )
    expect(judgePrompt({ ...brief, output: '' })).toContain('(nothing)')
  })
})

describe('the causes', () => {
  test('are asked for every judged step', () => {
    const p = groupPrompt([
      { id: '01.1', name: '01.1 a', verdict: 'product', why: 'no list' },
      { id: '01.2', name: '01.2 b', verdict: 'test', why: '' },
    ])
    expect(p).toContain('### 01.1 (product)\n\n01.1 a\n\nno list')
    expect(p).toContain('(no reason given)')
  })

  test('count each step once, and leave out a group with no cause or no step', () => {
    const text = JSON.stringify([
      { cause: 'a', steps: ['01.1', '09.9'] },
      { cause: 'b', steps: ['01.1', '01.2', 3] },
      { cause: '', steps: ['01.3'] },
      { cause: 'c' },
    ])
    expect(parseCauses(text, ['01.1', '01.2', '01.3'])).toEqual([
      { cause: 'a', steps: ['01.1'] },
      { cause: 'b', steps: ['01.2'] },
    ])
    expect(parseCauses('none', ['01.1'])).toEqual([])
  })
})

test('the judged store reads as empty when it is missing or broken', () => {
  for (const t of [undefined, 'no', '[]', 'null']) expect(parseJudgedStore(t)).toEqual({})
  expect(parseJudgedStore('{"p": {"id": "01.1"}}')).toEqual({ p: { id: '01.1' } } as never)
})

test('the last green commit is the latest one', () => {
  expect(
    lastGreen([
      { at: '2', commit: 'b' },
      { at: '1', commit: 'a' },
    ]),
  ).toBe('b')
  expect(lastGreen([])).toBeUndefined()
})

test('a test that the judge calls wrong is written again once for one text of a step (#val-heldout-judge-wrong-test)', () => {
  const before = { id: '01.1', action: 'test' as const, why: 'w' }
  expect(repairDue(undefined, 'test')).toBe(true)
  expect(repairDue(before, 'test')).toBe(true)
  expect(repairDue({ ...before, repaired: true }, 'test')).toBe(false)
  expect(repairDue(undefined, 'product')).toBe(false)
  expect(repairDue(undefined, undefined)).toBe(false)
})

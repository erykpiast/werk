import { describe, expect, test } from 'bun:test'
import { cardIdOf, cardTextOf, decisionLine, decisionsSection, nextDecisionId } from './decisions.ts'
import type { AgentDecision } from './decisions.ts'
import { arbiterPrompt, arbitrate, parseRuling } from './arbiter.ts'
import type { Session } from './build.ts'

const d = (o: Partial<AgentDecision> = {}): AgentDecision => ({
  ticket: 'v0/03',
  decision: 'd1',
  question: 'Where does the list live?',
  rule: 'The list lives in one file per project.',
  options: [
    { label: 'One file', why: 'the smallest change' },
    { label: 'A database', why: 'more moving parts' },
  ],
  chosen: 'One file',
  reason: 'It is the smallest change.',
  by: 'builder',
  source: 'builder',
  cards: ['proj-store'],
  ...o,
})

describe('the decisions agents make (#build-agent-decisions)', () => {
  test('ids count up per ticket', () => {
    expect(nextDecisionId([])).toBe('d1')
    expect(nextDecisionId([d(), d()])).toBe('d3')
  })

  test('a card id: the parent card, then words of the rule, unique against the map', () => {
    expect(cardIdOf(d(), () => false)).toBe('proj-store-list-lives-one-file')
    const taken = new Set(['proj-store-list-lives-one-file', 'proj-store-list-lives-one-file-2'])
    expect(cardIdOf(d(), (x) => taken.has(x))).toBe('proj-store-list-lives-one-file-3')
    expect(cardIdOf(d({ cards: [], rule: '!!' }), () => false)).toBe('agent-d1')
  })

  test('the card text: the rule as title, the reason as why, the question in the body, the rest as rejected options', () => {
    expect(cardTextOf(d())).toEqual({
      title: 'The list lives in one file per project.',
      why: 'It is the smallest change.',
      body: 'It answers: Where does the list live?\n\nthe smallest change',
      rejected: [{ title: 'A database', whyNot: 'more moving parts' }],
    })
    expect(cardTextOf(d({ options: [{ label: 'One file', why: '' }, { label: 'Two', why: '' }] })).rejected).toEqual([{ title: 'Two', whyNot: 'not chosen' }])
  })

  test('as text for a brief and a digest', () => {
    expect(decisionLine(d({ by: 'arbiter' }))).toBe('The list lives in one file per project. (the arbiter answered: Where does the list live?)')
    expect(decisionsSection([])).toBe('')
    expect(decisionsSection([d()])).toContain('- v0/03 d1: The list lives in one file per project. It is the smallest change.')
  })
})

describe('the arbiter (#build-arbiter)', () => {
  const ticket = { file: '03.md', num: 3, title: 'Lists', cites: ['proj-store'], blockedBy: [], stories: [], touches: [], whatToBuild: 'Keep lists.', acceptance: ['A list survives a restart'], checks: [], namesFiles: false }

  test('the prompt asks for the recommended answer and keeps blocking for questions with no rankable option', () => {
    const p = arbiterPrompt({ question: 'Which order?', source: 'grader', ticket, cards: [], made: [d()], options: [{ label: 'Insertion', why: 'now' }] })
    expect(p).toContain('Pick the option a careful engineer would recommend.')
    expect(p).toContain('A question of naming, wording, layout, error handling, scope or taste is never blocking.')
    expect(p).toContain('The grader raised it')
    expect(p).toContain('- Insertion: now')
    expect(p).toContain('- The list lives in one file per project. — It is the smallest change.')
  })

  test('a ruling is read from a JSON object, fenced or bare; the chosen option joins the options', () => {
    const r = parseRuling('```json\n{"rule": "Insertion order.", "options": [{"label": "Sorted"}], "chosen": "Insertion", "reason": "least change", "cards": ["#proj-store"], "blocking": false}\n```', 'Which order?')
    expect(r).toEqual({ question: 'Which order?', rule: 'Insertion order.', options: [{ label: 'Insertion', why: '' }, { label: 'Sorted', why: '' }], chosen: 'Insertion', reason: 'least change', cards: ['proj-store'] })
    expect(parseRuling('{"rule": "x", "chosen": "a", "blocking": true}', 'q')).toMatchObject({ blocking: true })
    expect(parseRuling('no json', 'q')).toBe('the arbiter did not answer with a JSON object')
    expect(parseRuling('{"rule": ""}', 'q')).toBe('the arbiter gave no rule or no chosen option')
  })

  test('an arbiter that fails twice leaves the first named option standing, so the run never waits on it', async () => {
    let calls = 0
    const broken: Session = async () => {
      calls++
      return { stdout: '', result: 'no json' }
    }
    const r = await arbitrate(broken, 'arb', { question: 'Which order?', source: 'grader', ticket, cards: [], made: [], options: [{ label: 'Insertion', why: 'now' }] })
    expect(calls).toBe(2)
    expect(r).toMatchObject({ rule: 'Insertion', chosen: 'Insertion', fallback: true })
    const ok: Session = async () => ({ stdout: '', result: '{"rule": "Sorted by name.", "chosen": "Sorted", "reason": "r"}' })
    expect(await arbitrate(ok, 'arb', { question: 'q', source: 'builder', ticket, cards: [{ id: 'proj-store', kind: 'card', title: 't', status: 'decided' } as never], made: [] })).toMatchObject({ rule: 'Sorted by name.', cards: ['proj-store'] })
  })
})

import { describe, expect, test } from 'bun:test'
import {
  becomesCard,
  cardTextOf,
  chosenIndexOf,
  decisionLine,
  decisionsSection,
  isStepQuestion,
  markChosen,
  nextDecisionId,
  sameAnswer,
  splitOption,
} from './decisions.ts'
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
  test('every decision becomes a card except a ruling on a dispute (#build-dispute)', () => {
    expect(becomesCard(d())).toBe(true)
    expect(becomesCard(d({ by: 'arbiter', source: 'grader' }))).toBe(true)
    expect(becomesCard(d({ by: 'arbiter', source: 'dispute' }))).toBe(false)
  })

  test('a question on a held-out step becomes no card and is no decision yet (#val-heldout-own-leaves)', () => {
    const question = d({ by: 'arbiter', source: 'heldout', chosen: '', blocking: true })
    expect([isStepQuestion(question), becomesCard(question)]).toEqual([true, false])
    // A held-out ruling that answers, and a blocking question of another source, are not one.
    expect(isStepQuestion(d({ source: 'heldout' }))).toBe(false)
    expect(isStepQuestion(d({ source: 'grader', blocking: true }))).toBe(false)
  })

  test('ids count up per ticket', () => {
    expect(nextDecisionId([])).toBe('d1')
    expect(nextDecisionId([d(), d()])).toBe('d3')
  })

  test('the card text: the rule as title, the reason as why, the chosen option’s own reasoning as body, the rest as rejected options (#build-decision-card)', () => {
    expect(cardTextOf(d({ review: ' Two people edit one list. ' }))).toEqual({
      title: 'The list lives in one file per project',
      why: 'It is the smallest change.',
      body: 'the smallest change',
      review: 'Two people edit one list.',
      rejected: [{ title: 'A database', whyNot: 'more moving parts' }],
    })
    expect(
      cardTextOf(
        d({
          options: [
            { label: 'One file', why: '' },
            { label: 'Two', why: '' },
          ],
        }),
      ),
    ).toEqual({
      title: 'The list lives in one file per project',
      why: 'It is the smallest change.',
      body: '',
      rejected: [{ title: 'Two', whyNot: 'not chosen' }],
    })
    // A body that only repeats the why is left out.
    expect(cardTextOf(d({ options: [{ label: 'One file', why: 'It is the smallest change.' }] })).body).toBe('')
  })

  test('the chosen option is marked by its place and is never among the rejected ones', () => {
    // The place wins over the words: the label at the index is the chosen one.
    expect(cardTextOf(d({ chosen: 'something else', chosenIndex: 1 })).rejected).toEqual([
      { title: 'One file', whyNot: 'the smallest change' },
    ])
    // With an index, a second option that only shares a prefix is a real alternative.
    const prefix = d({
      options: [
        { label: 'One file', why: '' },
        { label: 'One file, split per user', why: 'more files' },
      ],
      chosenIndex: 0,
    })
    expect(cardTextOf(prefix).rejected).toEqual([{ title: 'One file, split per user', whyNot: 'more files' }])
    // An index past the options falls back to the label.
    expect(chosenIndexOf(d({ chosenIndex: 7 }))).toBe(0)
  })

  test('an older record with the chosen text twice, with and without its reason, rejects neither copy', () => {
    const old = d({
      chosen: 'server/ and client/ — plain names, one folder per runtime',
      options: [
        { label: 'server/ and client/ — plain names, one folder per runtime', why: '' },
        { label: 'server/ and client/', why: 'plain names, one folder per runtime' },
        { label: 'src/ and web/', why: 'the names werk uses' },
      ],
    })
    expect(cardTextOf(old)).toMatchObject({
      body: 'plain names, one folder per runtime',
      rejected: [{ title: 'src/ and web/', whyNot: 'the names werk uses' }],
    })
    // The chosen text shortened, the option with a clause added after a comma.
    const short = d({
      chosen: 'A proxy to Vite',
      options: [
        { label: 'A proxy to Vite', why: '' },
        { label: 'A proxy to Vite, with its own update channel', why: 'x' },
        { label: 'Adapt each request', why: 'y' },
      ],
    })
    expect(cardTextOf(short).rejected.map((r) => r.title)).toEqual(['Adapt each request'])
    // A chosen text that names no option leaves every option rejected.
    expect(chosenIndexOf(d({ chosen: 'Neither' }))).toBe(-1)
    expect(cardTextOf(d({ chosen: 'Neither' })).rejected).toHaveLength(2)
  })

  test('two texts name the same answer once the reason is cut, or when one adds a clause', () => {
    expect(sameAnswer('One file — simplest', 'one file.')).toBe(true)
    expect(sameAnswer('One file', 'One file; per user')).toBe(true)
    expect(sameAnswer('One file', 'One filesystem')).toBe(false)
    expect(sameAnswer('', 'One file')).toBe(false)
  })

  test('a new decision marks the chosen option by its place; a chosen text that names none joins the options first', () => {
    const options = [
      { label: 'A database', why: 'heavy' },
      { label: 'One file', why: 'simplest' },
    ]
    expect(markChosen(options, 'One file')).toEqual({ options, chosen: 'One file', chosenIndex: 1 })
    expect(markChosen(options, 'One file — simplest of all')).toEqual({ options, chosen: 'One file', chosenIndex: 1 })
    expect(markChosen(options, 'Two files -- for each user')).toEqual({
      options: [{ label: 'Two files', why: 'for each user' }, ...options],
      chosen: 'Two files',
      chosenIndex: 0,
    })
    expect(splitOption('a — b — c')).toEqual({ label: 'a', why: 'b — c' })
  })

  test('as text for a brief and a digest', () => {
    expect(decisionLine(d({ by: 'arbiter' }))).toBe(
      'The list lives in one file per project. (the arbiter answered: Where does the list live?)',
    )
    expect(decisionsSection([])).toBe('')
    expect(decisionsSection([d()])).toContain('- v0/03 d1: The list lives in one file per project. It is the smallest change.')
  })
})

describe('the arbiter (#build-arbiter)', () => {
  const ticket = {
    file: '03.md',
    num: 3,
    title: 'Lists',
    cites: ['proj-store'],
    blockedBy: [],
    stories: [],
    touches: [],
    whatToBuild: 'Keep lists.',
    acceptance: ['A list survives a restart'],
    checks: [],
    namesFiles: false,
  }

  test('the prompt asks for the recommended answer and keeps blocking for questions with no rankable option', () => {
    const p = arbiterPrompt({
      question: 'Which order?',
      source: 'grader',
      ticket,
      cards: [],
      made: [d()],
      options: [{ label: 'Insertion', why: 'now' }],
    })
    expect(p).toContain('Pick the option a careful engineer would recommend.')
    expect(p).toContain('A question of naming, wording, layout, error handling, scope or taste is never blocking.')
    expect(p).toContain('The grader raised it')
    expect(p).toContain('- Insertion: now')
    expect(p).toContain('- The list lives in one file per project. — It is the smallest change.')
    expect(p).toContain('"review": "<the condition under which a person should review this answer')
  })

  test('a ruling is read from a JSON object, fenced or bare; the chosen option joins the options', () => {
    const r = parseRuling(
      '```json\n{"rule": "Insertion order.", "options": [{"label": "Sorted"}], "chosen": "Insertion", "reason": "least change", "cards": ["#proj-store"], "blocking": false}\n```',
      'Which order?',
    )
    expect(r).toEqual({
      question: 'Which order?',
      rule: 'Insertion order.',
      options: [
        { label: 'Insertion', why: '' },
        { label: 'Sorted', why: '' },
      ],
      chosen: 'Insertion',
      chosenIndex: 0,
      reason: 'least change',
      cards: ['proj-store'],
    })
    // The review condition is kept, and a chosen text with its reason marks its option by place.
    expect(
      parseRuling(
        '{"rule": "Sorted.", "options": [{"label": "Insertion"}, {"label": "Sorted"}], "chosen": "Sorted — readable", "review": " A list over 1000 items is slow. "}',
        'q',
      ),
    ).toMatchObject({ chosen: 'Sorted', chosenIndex: 1, review: 'A list over 1000 items is slow.' })
    expect(parseRuling('{"rule": "x", "chosen": "a", "blocking": true}', 'q')).toMatchObject({ blocking: true })
    // #build-decision-card: the short title of a ruling becomes the title of its card.
    expect(parseRuling('{"title": "Items keep their insertion order", "rule": "Insertion order.", "chosen": "a"}', 'q')).toMatchObject({
      title: 'Items keep their insertion order',
    })
    expect(parseRuling('no json', 'q')).toBe('the arbiter did not answer with a JSON object')
    expect(parseRuling('{"rule": ""}', 'q')).toBe('the arbiter gave no rule or no chosen option')
  })

  test('an arbiter that fails twice leaves the first named option standing, so the run never waits on it', async () => {
    let calls = 0
    const broken: Session = async () => {
      calls++
      return { stdout: '', result: 'no json' }
    }
    const r = await arbitrate(broken, 'arb', {
      question: 'Which order?',
      source: 'grader',
      ticket,
      cards: [],
      made: [],
      options: [{ label: 'Insertion', why: 'now' }],
    })
    expect(calls).toBe(2)
    expect(r).toMatchObject({ rule: 'Insertion', chosen: 'Insertion', fallback: true })
    const ok: Session = async () => ({ stdout: '', result: '{"rule": "Sorted by name.", "chosen": "Sorted", "reason": "r"}' })
    expect(
      await arbitrate(ok, 'arb', {
        question: 'q',
        source: 'builder',
        ticket,
        cards: [{ id: 'proj-store', kind: 'card', title: 't', status: 'decided' } as never],
        made: [],
      }),
    ).toMatchObject({ rule: 'Sorted by name.', cards: ['proj-store'] })
  })
})

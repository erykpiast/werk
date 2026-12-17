import { expect, test } from 'bun:test'
import {
  ARBITER_TOOLS,
  areaOfLine,
  decideRequestOf,
  disputeArbiterPrompt,
  firstOptionRequest,
  type GapAnswer,
  gapArbiterPrompt,
  parseGapAnswers,
  parseRulings,
  sameAreaTwice,
} from './arbiter.ts'
import { GRADER_TOOLS } from './grade.ts'

const brief = {
  whatToBuild: 'Sort the list.',
  criteria: ['The list is sorted.'],
  stories: [],
  closure: [{ id: 'list', title: 'The list is shown in one column', why: 'One column reads fast.', body: '', options: [] }],
}
const decision = {
  id: 'w-01-d1',
  ticket: 'w/01',
  run: 'w.r1',
  obligation: 'o',
  question: 'q',
  options: [{ label: 'a', why: '' }],
  chosen: 0,
  rule: 'A rule of the run.',
  why: 'Because.',
  review: 'r',
  card: 'list',
  basis: [],
}

test('the arbiter reads with the same fixed list as a judge, so it can change nothing', () => {
  expect(ARBITER_TOOLS).toEqual(GRADER_TOOLS)
  expect(ARBITER_TOOLS.some((tool) => /Edit|Write/.test(tool))).toBe(false)
})

test('the gap prompt holds the questions, the ticket, the cards, the run decisions and the rule that a recommended option wins', () => {
  const prompt = gapArbiterPrompt({
    ticket: 'title: Sort\n',
    brief,
    decisions: [decision],
    gaps: [{ item: 'card:list', gap: 'The sort order is open: by name (recommended), or by date.' }],
  })
  expect(prompt).toContain('- card:list: The sort order is open: by name (recommended), or by date.')
  expect(prompt).toContain('title: Sort')
  expect(prompt).toContain('### #list — The list is shown in one column')
  expect(prompt).toContain('A rule of the run.')
  expect(prompt).toContain('An option that the gap marks as recommended wins, unless a decided card above forbids it')
  expect(prompt).toContain('a secret, an account or a resource that does not exist, or every option breaks a decided card')
  expect(prompt).not.toContain('Your first answer left')
  expect(gapArbiterPrompt({ ticket: 't', brief, decisions: [], gaps: [], reask: true })).toContain('Your first answer left some questions')
})

test('the dispute prompt holds each disputed line with the grader finding and the builder reason', () => {
  const prompt = disputeArbiterPrompt({
    ticket: 'title: Export\n',
    brief,
    decisions: [],
    disputes: [{ item: 'criterion-1', reason: 'the empty-list test is in the export tests', finding: 'No test for an empty list' }],
  })
  expect(prompt).toContain('- criterion-1')
  expect(prompt).toContain('grader finding: No test for an empty list')
  expect(prompt).toContain('builder reason: the empty-list test is in the export tests')
  expect(prompt).toContain('"ruling": "waived"')
})

test('a decision answer and a block answer are read from lines of JSON, and a line that is neither is passed over', () => {
  const answers = parseGapAnswers(
    [
      'Thinking about it.',
      '{"item": "card:list", "question": "Sort by what?", "options": [{"label": "Name", "why": "recommended"}, {"label": "Date", "why": "slower"}], "chosen": "Name", "rule": "Sort by name.", "why": "It is recommended.", "review": "A person wants dates", "card": "list", "basis": [{"card": "other", "reason": "it sets the column"}]}',
      '- {"item": "scope", "blocked": true, "question": "Which account pays?", "why": "the account does not exist", "options": ["The team account", "A new account"]}',
      '{"item": "criterion-1", "question": "no options"}',
      '{not json',
    ].join('\n'),
  )
  expect(answers.map((a) => [a.kind, a.item])).toEqual([
    ['decided', 'card:list'],
    ['blocked', 'scope'],
  ])
  const blocked = answers[1] as Extract<GapAnswer, { kind: 'blocked' }>
  expect(blocked.options).toEqual(['The team account', 'A new account'])
})

test('a decision answer becomes the words of a decide call, with the basis lines and the statement that no other option was weighed', () => {
  const [answer] = parseGapAnswers(
    '{"item": "i", "question": "Q?", "options": [{"label": "Name", "why": "recommended"}, {"label": "Date", "why": ""}], "chosen": "Name", "rule": "R.", "why": "W.", "review": "V", "card": "list", "basis": [{"card": "other", "reason": "it sets the column"}, {"card": "list", "reason": "same card"}]}',
  )
  expect(decideRequestOf(answer as Extract<GapAnswer, { kind: 'decided' }>)).toEqual({
    question: 'Q?',
    options: ['Name — recommended', 'Date'],
    chosen: 'Name',
    rule: 'R.',
    why: 'W.',
    review: 'V',
    cards: ['list', 'other'],
    basis: ['other — it sets the column'],
  })
  const [alone] = parseGapAnswers(
    '{"item": "i", "question": "Q?", "options": [{"label": "Only", "why": "the one"}], "chosen": "Only", "rule": "R.", "why": "W.", "review": "V", "card": "list", "unchallenged": "No other answer exists."}',
  )
  expect(decideRequestOf(alone as Extract<GapAnswer, { kind: 'decided' }>)).toMatchObject({
    unchallenged: 'No other answer exists.',
    cards: ['list'],
    basis: [],
  })
})

test('when the arbiter cannot rank twice, the first option it named stands as a one-option decision of the first cited card', () => {
  const blocked = {
    kind: 'blocked' as const,
    item: 'i',
    question: 'Which account pays?',
    why: 'it does not exist',
    options: ['The team account — cheap', 'A new account'],
  }
  expect(firstOptionRequest(blocked, 'list')).toMatchObject({
    question: 'Which account pays?',
    options: ['The team account'],
    chosen: 'The team account',
    cards: ['list'],
    basis: [],
    unchallenged: expect.stringContaining('could not rank'),
  })
  expect(firstOptionRequest({ ...blocked, options: [] }, 'list')).toBeUndefined()
  expect(firstOptionRequest(blocked, '')).toBeUndefined()
})

test('a ruling is waived or upheld with a reason, and the first ruling on a line stands', () => {
  expect(
    parseRulings(
      [
        '{"item": "criterion-1", "ruling": "waived", "reason": "The test exists."}',
        '{"item": "criterion-1", "ruling": "upheld", "reason": "Again."}',
        '{"item": "scope", "ruling": "upheld", "reason": "It is out of scope."}',
        '{"item": "card:x", "ruling": "maybe", "reason": "r"}',
        '{"item": "card:y", "ruling": "waived", "reason": ""}',
      ].join('\n'),
    ),
  ).toEqual([
    { item: 'criterion-1', ruling: 'waived', reason: 'The test exists.' },
    { item: 'scope', ruling: 'upheld', reason: 'It is out of scope.' },
  ])
})

test('the area of a failed line is its review area or its own grader line, and two passes share an area when a line of each does', () => {
  expect(areaOfLine('design:a.ts:4')).toBe('design')
  expect(areaOfLine('card:list')).toBe('card:list')
  expect(areaOfLine('criterion-1')).toBe('criterion-1')
  expect(sameAreaTwice(['design:a.ts:4'], ['design:b.ts:9'])).toBe(true)
  expect(sameAreaTwice(['card:list'], ['card:other'])).toBe(false)
  expect(sameAreaTwice([], ['scope'])).toBe(false)
  expect(sameAreaTwice(['scope'], ['scope'])).toBe(true)
})

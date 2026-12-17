import { describe, expect, test } from 'bun:test'
import type { Ticket } from './board.ts'
import {
  acceptedByReview,
  attemptsAccept,
  joinResults,
  originOf,
  parseReview,
  proposedSince,
  REVIEW_TOOLS,
  reviewPrompt,
  reviewScope,
  reviewSession,
  renderProposal,
  unknownCards,
} from './card-review.ts'
import type { ReviewResult } from './card-review.ts'
import { fold } from './fold.ts'
import type { Event } from './types.ts'

let seq = 0
const ev = (type: string, payload: object): Event => ({
  seq: ++seq,
  at: `2026-11-01T10:00:${String(seq % 60).padStart(2, '0')}Z`,
  actor: 'agent',
  type: type as never,
  payload,
})
const card = (id: string, o: object = {}) =>
  ev('node.added', { id, kind: 'card', title: `Title of ${id}`, status: 'decided', who: 'me', noBasis: true, ...o })
const ghost = (id: string, o: object = {}) =>
  ev('node.proposed', {
    id,
    kind: 'card',
    title: `Title of ${id}`,
    why: `Why of ${id}`,
    body: `Body of ${id}`,
    status: 'decided',
    who: 'you',
    ...o,
  })

const ticketWith = (id: string, cards: Array<string | undefined>, obligations: string[] = []) =>
  ({
    id,
    decisions: cards.map((c, i) => ({ decision: `d${i + 1}`, question: `Question ${i + 1}?`, card: c })),
    obligations: obligations.map((o) => ({ id: o, at: 't', cites: [] })),
  }) as unknown as Ticket

describe('which cards the review reads (#build-run-review)', () => {
  const events = [
    card('root'),
    card('kid', { parent: 'root' }),
    // A builder's decision became this card.
    ghost('from-decision', { parent: 'kid' }),
    // A card the builder proposed directly, for a card obligation of its ticket. The obligation
    // itself is on the board.
    ghost('from-obligation', { parent: 'kid', obligation: 'ob1' }),
    // The planner's answer: a proposed card under the root of the planned subtree, which is the run.
    card('r'),
    ghost('from-plan', { parent: 'r' }),
    // Not the run's: another proposal under another card, and an option of a run's card.
    ghost('somebody-elses', { parent: 'kid' }),
    ghost('from-decision:opt0', { kind: 'option', title: 'A database', why_not: 'Heavier.' }),
    ev('edge.added', { from: 'from-decision:opt0', to: 'from-decision', type: 'alternative_to' }),
    // A decision whose card a person accepted already.
    card('accepted-card', { parent: 'kid' }),
  ]
  const g = fold(events)

  test('reads the pending cards of the builders and of the planner, once each, and no option and no accepted card', () => {
    const tickets = [ticketWith('r/01', ['from-decision', 'accepted-card', undefined], ['ob1']), ticketWith('r/02', ['from-decision'])]
    expect(reviewScope(g, { run: 'r', tickets }).sort()).toEqual(['from-decision', 'from-obligation', 'from-plan'])
  })

  test('a run with no pending proposal reads nothing', () => {
    expect(reviewScope(fold([card('r'), card('kid', { parent: 'r' })]), { run: 'r', tickets: [ticketWith('r/01', [])] })).toEqual([])
  })

  test('names where a card came from', () => {
    const tickets = [ticketWith('r/01', ['from-decision'])]
    expect(originOf(tickets, 'from-decision')).toBe('a decision of the builder of ticket r/01 (d1): Question 1?')
    expect(originOf(tickets, 'from-plan')).toContain('the plan')
  })

  test('shows a card with its parent, its held links, its options and its review condition', () => {
    const withLinks = fold([
      card('kid'),
      card('store'),
      ghost('c1', { parent: 'kid', noAlternative: false }),
      ev('edge.added', { from: 'c1', to: 'store', type: 'depends_on', why: 'It takes the store.' }),
      ghost('c1:opt0', { kind: 'option', title: 'A database', why_not: 'Heavier.' }),
      ev('edge.added', { from: 'c1:opt0', to: 'c1', type: 'alternative_to' }),
      ev('kill.added', {
        id: 'c1',
        criterion: { form: 'manual', trigger: 'none', state: 'unmonitored', text: 'Two people edit one list.' },
      }),
      ghost('c2', { parent: 'kid', noBasis: true, noAlternative: true }),
    ])
    const text = renderProposal(withLinks, 'c1', 'the plan')
    expect(text).toContain('### #c1 — Title of c1')
    expect(text).toContain('parent: #kid — Title of kid')
    expect(text).toContain('why: Why of c1')
    expect(text).toContain('- #store — Title of store: It takes the store.')
    expect(text).toContain('- A database — Heavier.')
    expect(text).toContain('- Two people edit one list.')
    const bare = renderProposal(withLinks, 'c2', 'the plan')
    expect(bare).toContain('depends_on: none, on record as intended')
    expect(bare).toContain('rejected options: none, on record as intended')
    expect(renderProposal(withLinks, 'gone', 'x')).toContain('(not in the map)')
  })

  test('the prompt holds the role text, the run and every card', () => {
    const p = reviewPrompt('ROLE TEXT', g, {
      run: 'r',
      tickets: [ticketWith('r/01', ['from-decision'])],
      scope: ['from-decision', 'from-plan'],
    })
    expect(p.startsWith('ROLE TEXT')).toBe(true)
    expect(p).toContain('These 2 proposed cards wait for a person.')
    expect(p).toContain('### #from-decision — Title of from-decision')
    expect(p).toContain('### #from-plan — Title of from-plan')
    expect(reviewPrompt('R', g, { run: 'r', tickets: [], scope: ['from-plan'] })).toContain('These 1 proposed card wait')
  })
})

describe('the review has no accept path (#build-run-review)', () => {
  test('no accept, remove, restore or reopen in the tool list, and no Bash that is not a werk verb', () => {
    expect(REVIEW_TOOLS.some((t) => /accept|remove|restore|reopen|rederive/.test(t))).toBe(false)
    expect(REVIEW_TOOLS.filter((t) => t.startsWith('Bash(')).every((t) => t.startsWith('Bash(werk '))).toBe(true)
  })

  test('spots the accept verb in a shell command, in each way an agent writes it', () => {
    for (const c of [
      'werk accept x --actor you',
      'cd p && werk accept x',
      'bun src/cli.ts accept x --actor you',
      'echo hi; werk accept x',
      '(werk accept x)',
      "sh -c 'werk accept x'",
    ]) {
      expect(attemptsAccept(c)).toBe(true)
    }
    for (const c of [
      'werk add accept-rule --title "x"',
      'werk show accepted-card',
      'werk discard accept',
      'echo werk accept',
      'grep accept src/cli.ts',
    ]) {
      expect(attemptsAccept(c)).toBe(c === 'echo werk accept')
    }
  })

  test("reads an accept that carries the review's session tag, whatever its actor, and no other", () => {
    const tagged = (type: string, payload: object, session: string, actor: 'you' | 'agent' = 'agent'): Event => ({
      ...ev(type, payload),
      actor,
      session,
    })
    const events = [
      ev('node.proposed', { id: 'a', kind: 'card' }),
      // A person's accept in the window has no tag.
      ev('change.accepted', { id: 'a' }),
      { ...ev('change.accepted', { id: 'b' }), actor: 'you' as const },
      // Another session's accept is not this review's.
      tagged('change.accepted', { id: 'c' }, 'card-review:r1:other'),
      // The review's own accept, with the claim only a person may make, and a repeat.
      tagged('change.accepted', { id: 'd' }, 'card-review:r1:abc', 'you'),
      tagged('change.accepted', { id: 'd' }, 'card-review:r1:abc'),
      tagged('change.accepted', { id: 'e' }, 'card-review:r1:abc'),
      tagged('node.proposed', { id: 'f', kind: 'card' }, 'card-review:r1:abc'),
    ]
    expect(acceptedByReview(events, 'card-review:r1:abc')).toEqual(['d', 'e'])
    expect(acceptedByReview(events.slice(0, 3), 'card-review:r1:abc')).toEqual([])
    expect(reviewSession('r1', 'abc')).toBe('card-review:r1:abc')
    expect(proposedSince(events, 0)).toEqual(['a', 'f'])
  })
})

describe('the review answer (#build-run-review)', () => {
  const answer = {
    groups: [
      {
        title: 'Storage',
        cards: [
          { id: '#list-one-file', sentence: 'The list lives in one file.' },
          { id: 'list-backup', sentence: ' A backup\nis a copy. ' },
        ],
      },
      { title: 'Empty', cards: [] },
      { cards: [{ id: 'naming', sentence: '' }, { sentence: 'no id' }] },
    ],
    notes: [
      { kind: 'merged', card: 'list-file', text: 'Into #list-one-file.' },
      { kind: 'moved', card: 'naming', text: 'From #kid to #root.' },
      { kind: 'discarded', card: 'dup', text: 'It repeats #store.' },
      { kind: 'renamed', card: 'x', text: 'ignored' },
      { kind: 'merged' },
    ],
  }

  test('reads groups with their cards and the notes, and drops what has no id or no kind', () => {
    const r = parseReview(`I reviewed the cards.\n\`\`\`json\n${JSON.stringify(answer)}\n\`\`\``) as ReviewResult
    expect(r.groups).toEqual([
      {
        title: 'Storage',
        cards: [
          { id: 'list-one-file', sentence: 'The list lives in one file.' },
          { id: 'list-backup', sentence: 'A backup is a copy.' },
        ],
      },
      { title: 'Other', cards: [{ id: 'naming', sentence: '' }] },
    ])
    expect(r.notes.map((n) => [n.kind, n.card])).toEqual([
      ['merged', 'list-file'],
      ['moved', 'naming'],
      ['discarded', 'dup'],
    ])
  })

  test('reads the bare object, a bare list of groups, and an answer with no notes', () => {
    expect((parseReview(`Done. ${JSON.stringify({ groups: answer.groups.slice(0, 1) })}`) as ReviewResult).notes).toEqual([])
    const list = parseReview(JSON.stringify(answer.groups.slice(0, 1))) as ReviewResult
    expect(list.groups[0].title).toBe('Storage')
    expect(list.notes).toEqual([])
  })

  test('says why an answer cannot be read', () => {
    expect(parseReview('All fine.')).toBe('its answer holds no list of groups')
    expect(parseReview('{"groups": "none"}')).toBe('its answer holds no list of groups')
    expect(parseReview('{"groups": []}')).toBe('its answer lists no card')
    expect(parseReview('{"groups": [{"title": "T", "cards": [{"sentence": "no id"}]}]}')).toBe('its answer lists no card')
  })

  test('names the cards of a result that are not in the map, and joins two results of one run', () => {
    const a: ReviewResult = {
      groups: [
        {
          title: 'A',
          cards: [
            { id: 'x', sentence: '' },
            { id: 'y', sentence: '' },
            { id: 'x', sentence: '' },
          ],
        },
      ],
      notes: [{ kind: 'merged', card: 'm', text: '' }],
      unknown: ['y'],
    }
    const b: ReviewResult = { groups: [{ title: 'B', cards: [{ id: 'z', sentence: '' }] }], notes: [], unknown: ['z', 'y'] }
    expect(unknownCards(a, (id) => id === 'x')).toEqual(['y'])
    const j = joinResults(a, b)
    expect(j.groups.map((g) => g.title)).toEqual(['A', 'B'])
    expect(j.notes).toHaveLength(1)
    expect(j.unknown).toEqual(['y', 'z'])
    expect(joinResults({ groups: [], notes: [] }, { groups: [], notes: [] })).toEqual({ groups: [], notes: [] })
  })
})

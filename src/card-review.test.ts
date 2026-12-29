import { describe, expect, test } from 'bun:test'
import type { Ticket } from './board.ts'
import {
  acceptedByReview,
  attemptsAccept,
  decisionsFile,
  joinResults,
  mapPath,
  openDecisions,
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
import type { AgentDecision } from './decisions.ts'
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
    decisions: cards.map((c, i) => ({ ticket: id, decision: `d${i + 1}`, question: `Question ${i + 1}?`, card: c })),
    obligations: obligations.map((o) => ({ id: o, at: 't', cites: [] })),
  }) as unknown as Ticket

/** A decision of a builder with no record yet. */
const made = (ticket: string, decision: string, o: Partial<AgentDecision> = {}): AgentDecision => ({
  ticket,
  decision,
  question: `Question of ${decision}?`,
  rule: `Rule of ${decision}.`,
  options: [{ label: 'One', why: '' }],
  chosen: 'One',
  reason: `Reason of ${decision}.`,
  by: 'builder',
  source: 'builder',
  cards: [],
  ...o,
})
const withDecisions = (id: string, decisions: AgentDecision[], cites?: Record<string, string>) =>
  ({ id, title: `Ticket ${id}`, decisions, obligations: [], cites }) as unknown as Ticket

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
    expect(originOf(tickets, 'from-decision')).toBe('recorded for r/01:d1 (Question 1?)')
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

  test('reads what an earlier review of the run proposed before it failed, and no other review of it', () => {
    const by = (id: string, session: string): Event => ({ ...ghost(id, { parent: 'kid' }), session })
    const log = [card('kid'), by('left-over', 'card-review:r:abc'), by('other-run', 'card-review:q:abc')]
    expect(reviewScope(fold(log), { run: 'r', tickets: [], events: log })).toEqual(['left-over'])
  })
})

describe('the decisions the review reads (#build-run-review)', () => {
  const g = fold([card('root'), card('a', { parent: 'root' }), card('a-deep', { parent: 'a' }), card('b', { parent: 'root' })])

  test('are the ones with no card and no reason, without a ruling on a dispute or a question on a held-out step', () => {
    const t = withDecisions('r/01', [
      made('r/01', 'd1'),
      made('r/01', 'd2', { card: 'x' }),
      made('r/01', 'd3', { noCard: 'A fact of the code.' }),
      made('r/01', 'd4', { by: 'arbiter', source: 'dispute' }),
      made('r/01', 'd5', { by: 'arbiter', source: 'heldout', blocking: true }),
    ])
    expect(openDecisions([t]).map((d) => d.decision)).toEqual(['d1'])
  })

  test('the path of a card runs from its root, over proposed links too, and a cycle ends', () => {
    expect(mapPath(g, 'a-deep')).toEqual(['root', 'a', 'a-deep'])
    expect(mapPath(fold([card('a'), ghost('b', { parent: 'a' })]), 'b')).toEqual(['a', 'b'])
    const loop = {
      ...g,
      edges: [
        { from: 'a', to: 'b', type: 'refines' as const },
        { from: 'b', to: 'a', type: 'refines' as const },
      ],
    }
    expect(mapPath(loop, 'a')).toEqual(['b', 'a'])
  })

  test('the file orders them by part of the map and by card, and names the lines of each part', () => {
    const tickets = [
      withDecisions('r/01', [made('r/01', 'd1', { cards: ['b'] }), made('r/01', 'd2', { cards: ['gone', 'a-deep'] })]),
      withDecisions(
        'r/02',
        [
          made('r/02', 'd1', {
            title: 'The list lives in one file.',
            cards: ['a'],
            basis: { a: 'It takes the list.' },
            options: [
              { label: 'One', why: '' },
              { label: 'A database', why: 'heavier' },
            ],
            review: 'Two people edit it.',
          }),
          made('r/02', 'd2', { unchallenged: 'Nothing else came up.' }),
          made('r/02', 'd3'),
        ],
        { b: 'hash' },
      ),
      withDecisions('r/03', [made('r/03', 'd1')]),
    ]
    const { text, parts } = decisionsFile(g, tickets, ['### #p1 — A proposal', '### #p2 — Another'])
    // Under its card: the first cited card the map holds, else the first card its ticket cites.
    expect([...text.matchAll(/^(?:####|###|##) (\S+(?: #\S+)?)/gm)].map((m) => m[1])).toEqual([
      '#a',
      'under #a',
      'r/02:d1',
      'under #a-deep',
      'r/01:d2',
      '#b',
      'under #b',
      'r/01:d1',
      'r/02:d2',
      'r/02:d3',
      'No',
      'r/03:d1',
      'Proposed',
      '#p1',
      '#p2',
    ])
    expect(parts.map((p) => [p.title.split(' ')[0], p.count])).toEqual([
      ['#a', 2],
      ['#b', 3],
      ['No', 1],
      ['Proposed', 2],
    ])
    const lines = text.split('\n')
    for (const p of parts) {
      expect(lines[p.from - 1]).toBe(`## ${p.title}`)
      expect(p.to === lines.length || lines[p.to]!.startsWith('## ')).toBe(true)
    }
    expect(text).toContain('### under #a-deep — Title of a-deep (root > a > a-deep)')
    for (const line of [
      '#### r/02:d1 — The list lives in one file',
      'ticket: Ticket r/02; made by the builder (builder)',
      'question: Question of d1?',
      'rule: Rule of d1.',
      'why: Reason of d1.',
      'chosen: One',
      'rejected: A database — heavier',
      'review condition: Two people edit it.',
      'cites: #a — It takes the list.',
      'no other option weighed: Nothing else came up.',
    ])
      expect(text).toContain(line)
  })

  test('a run with no open decision and no proposal gives an empty file', () => {
    expect(decisionsFile(g, [], [])).toEqual({ text: '', parts: [] })
  })

  test('the prompt holds the role text, the sizes, the time limit, the files and the lines of each part', () => {
    const p = reviewPrompt('ROLE TEXT\n', {
      run: 'r',
      open: 7,
      proposals: 2,
      parts: [{ title: '#a — Title of a', count: 7, from: 1, to: 90 }],
      minutes: 120,
      until: '18:40',
      dir: '/p/.werk/runs/r-review',
      code: '/target',
    })
    expect(p.startsWith('ROLE TEXT\n\n## This run: r')).toBe(true)
    expect(p).toContain('7 decision(s) have no card. 2 proposed card(s) wait already.')
    expect(p).toContain('Time limit: 120 minute(s). Your session ends at 18:40')
    for (const line of [
      '/p/.werk/runs/r-review/brief.md',
      '/p/.werk/runs/r-review/rules.md',
      '/p/.werk/runs/r-review/decisions.md',
      '/target',
    ])
      expect(p).toContain(line)
    expect(p).toContain('| #a — Title of a | 7 | 1-90 |')
  })
})

describe('the review has no accept path (#build-run-review)', () => {
  test('no accept, remove, restore or reopen in the tool list, and no Bash but the clock and werk verbs', () => {
    expect(REVIEW_TOOLS.some((t) => /accept|remove|restore|reopen|rederive/.test(t))).toBe(false)
    expect(REVIEW_TOOLS.filter((t) => t.startsWith('Bash(') && t !== 'Bash(date:*)').every((t) => t.startsWith('Bash(werk '))).toBe(true)
    expect(REVIEW_TOOLS).toContain('Agent')
    expect(REVIEW_TOOLS).toContain('Bash(werk card-decision:*)')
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
  })

  test('a result with no card stands: a review can find that no decision needs one', () => {
    expect(parseReview('{"groups": []}')).toEqual({ groups: [], notes: [] })
    expect(parseReview('{"groups": [{"title": "T", "cards": [{"sentence": "no id"}]}]}')).toEqual({ groups: [], notes: [] })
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
    expect(joinResults({ groups: [], notes: [], alone: true }, { groups: [], notes: [] }).alone).toBe(true)
  })
})

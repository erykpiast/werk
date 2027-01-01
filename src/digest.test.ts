import { describe, expect, test } from 'bun:test'
import { foldBoard } from './board.ts'
import type { BoardEvent } from './board.ts'
import type { ReviewOutcome } from './card-review.ts'
import { digestOf, reviewLines } from './digest.ts'
import type { PassFacts } from './pipeline.ts'

let seq = 0
const ev = (type: string, payload: object): BoardEvent => ({
  seq: ++seq,
  at: `2026-10-31T10:00:${String(seq).padStart(2, '0')}Z`,
  actor: 'agent',
  type: type as never,
  payload: payload as never,
})

describe('the run digest (#build-run-digest)', () => {
  const events = [
    ev('run.started', { run: 'r', pid: 1, stamp: { commit: 'abcdef1234567890', dirty: 'ff00ff00ff00' } }),
    ev('ticket.planned', { id: 'r/01', run: 'r', file: 'f', title: 'List', blockedBy: [] }),
    ev('ticket.planned', { id: 'r/02', run: 'r', file: 'f', title: 'Sort', blockedBy: [] }),
    ev('ticket.planned', { id: 'r/03', run: 'r', file: 'f', title: 'Share', blockedBy: ['r/02'] }),
    ev('ticket.over-budget', { id: 'r/01', loopRun: 'b1', pass: 1, spentUsd: 2, lineUsd: 1.5 }),
    ev('ticket.build.ended', { id: 'r/01', loopRun: 'b1', result: 'green', costUsd: 2 }),
    ev('ticket.moved', { id: 'r/01', to: 'building' }),
    ev('ticket.moved', { id: 'r/01', to: 'merging' }),
    ev('ticket.moved', { id: 'r/01', to: 'done' }),
    ev('ticket.over-budget', { id: 'r/02', loopRun: 'b2', pass: 1, spentUsd: 5, lineUsd: 1.5 }),
    ev('ticket.build.ended', { id: 'r/02', loopRun: 'b2', result: 'cap', costUsd: 5 }),
    ev('ticket.moved', { id: 'r/02', to: 'blocked', reason: 'stuck: no progress', check: 'stuck' }),
    ev('ticket.decision', {
      id: 'r/01',
      decision: 'd1',
      question: 'Where?',
      rule: 'One file.',
      options: [{ label: 'One file', why: '' }],
      chosen: 'One file',
      reason: 'small',
      by: 'builder',
      source: 'builder',
      cards: [],
    }),
    ev('ticket.decision', {
      id: 'r/02',
      decision: 'd1',
      question: 'Which provider?',
      rule: 'Wait.',
      options: [],
      chosen: 'Wait',
      reason: 'no account',
      by: 'arbiter',
      source: 'grader',
      cards: [],
      blocking: true,
    }),
    ev('ticket.decision.carded', { id: 'r/01', decision: 'd1', card: 'store-one-file' }),
  ]
  const tickets = [...foldBoard(events).tickets.values()]
  const pass = (o: Partial<PassFacts>): PassFacts => ({
    ticket: 'r/01',
    loopRun: 'b',
    pass: 1,
    at: '2026-10-31T11:00:00Z',
    ms: 1,
    costUsd: 0,
    green: true,
    ...o,
  })
  const passes = [
    // A pass of an older board's ticket with the same id: not this run's.
    pass({ ticket: 'r/01', green: false, at: '2026-10-01T00:00:00Z' }),
    pass({ ticket: 'r/01', green: true, masked: ['old test'] }),
    pass({ ticket: 'r/02', green: false, failureRecord: { class: 'code', charged: true, fingerprint: 'f', why: '' } }),
    pass({ ticket: 'r/02', green: false, rung: 'fresh', failureRecord: { class: 'env', charged: false, fingerprint: 'g', why: '' } }),
    pass({ ticket: 'other/01', green: false }),
  ]

  test('each decision line ends with what the review made of it, and a decision it did not close is named (#build-run-review)', () => {
    const at = (card: string | undefined, o: object) =>
      digestOf({
        run: 'r',
        events,
        passes: [],
        behind: () => [],
        tickets: tickets.map((t) => (t.id === 'r/01' ? { ...t, decisions: [{ ...t.decisions[0]!, card, ...o }] } : t)),
      }).text
    expect(at('store', { amend: true })).toContain('— in a proposed amend of #store')
    expect(at(undefined, { noCard: 'A fact of the code.' })).toContain('— no card: A fact of the code.')
    const open = at(undefined, {})
    expect(open).toContain('## Decisions with no card and no reason')
    // r/02 decides too, and no review read it either.
    expect(open).toContain('2 decision(s) have no card and no reason. The next end of the run reviews them: r/01:d1, r/02:d1.')
  })

  test('counts, questions first, parked with what waits, decisions with their cards, masked tests, measures', () => {
    const d = digestOf({
      run: 'r',
      tickets,
      events,
      passes,
      heldout: { id: 'r/01', green: false, failed: ['01.1 shows'], binderErrors: ['01.2: no screen'] },
      behind: (id) => (id === 'r/02' ? ['r/03'] : []),
    })
    expect(d).toMatchObject({ merged: 1, parked: 1, decisions: 2, questions: 1 })
    expect(d.text).toContain(
      '1 merged, 1 parked, 1 waiting, 2 decisions made by agents, 1 open question. Cost $7.00. Pipeline abcdef12+ff00ff00ff00.',
    )
    expect(d.text.indexOf('## Questions only you can answer')).toBeLessThan(d.text.indexOf('## Parked'))
    expect(d.text).toContain('- r/02: Which provider?')
    expect(d.text).toContain('- r/02 Sort — stuck: no progress; 1 ticket(s) wait on it: r/03')
    expect(d.text).toContain('- r/01 d1: One file. (the builder answered: Where?) — proposed as #store-one-file')
    expect(d.text).toContain('- r/01 List — 0 passes, $2.00')
    expect(d.text).toContain('- r/03 Share — blocked, waits on r/02')
    expect(d.text).toContain('- old test')
    expect(d.text).toContain('- red: 01.1 shows')
    expect(d.text).toContain('- not run: 01.2: no screen')
    expect(d.text).toContain('- passes: 3, red 2, charged 1')
    expect(d.text).toContain('- red passes by class: code 1, env 1')
    expect(d.text).toContain('- passes that repeated an earlier tree and failure: 1')
    expect(d.text).toContain('- cost per merged ticket: $7.00')
    expect(d.text).toContain('- tickets over budget: 2, 1 of them merged')
  })

  test('the final run red steps show by the error they share, product defects first (#val-heldout-final-sort)', () => {
    const heldout = {
      id: 'r/01',
      green: false,
      failed: ['01.1 a', '02.1 b', '03.1 c'],
      groups: [
        {
          summary: 'request is not a function',
          steps: ['01.1 a', '02.1 b'],
          cause: 'test' as const,
          why: 'the test calls the client wrongly',
        },
        { summary: 'unknown card', steps: ['03.1 c'], cause: 'product' as const, why: 'the command rejects a removed card' },
      ],
    }
    const d = digestOf({ run: 'q', tickets: [], events: [], passes: [], heldout, behind: () => [] })
    expect(d.text).toContain('3 step(s) red and 0 not run on the last merge.')
    expect(d.text).toContain('The red steps have 2 causes:')
    expect(d.text.indexOf('a defect in the product, 1 step: unknown card')).toBeLessThan(d.text.indexOf('a fault in the test, 2 steps'))
    expect(d.text).toContain('  - red: 01.1 a\n  - red: 02.1 b')
    expect(d.text).not.toContain('\n- red: 01.1 a')
  })

  test('each step the judge rewrote, dropped or did not count is listed, and its question is no decision (#val-heldout-own-leaves)', () => {
    const judged = (action: string, more: object = {}) =>
      ev('ticket.step-judged', { id: 'y/01', step: `01.1 ${action}`, action, why: 'because', ...more })
    const own = [
      ev('ticket.planned', { id: 'y/01', run: 'y', file: 'f', title: 'List', blockedBy: [] }),
      judged('rewritten', { card: 'tabs', quote: 'The Map tab opens the last card' }),
      judged('dropped', { why: '' }),
      judged('test'),
      judged('product'),
      judged('product', { step: '01.1 filed', followUp: 'y/02' }),
      ev('ticket.decision', {
        id: 'y/01',
        decision: 'd1',
        question: 'Held-out step 01.1 a: which?',
        rule: 'which?',
        options: [],
        chosen: '',
        reason: 'two cards disagree',
        by: 'arbiter',
        source: 'heldout',
        cards: [],
        blocking: true,
      }),
    ]
    const d = digestOf({ run: 'y', tickets: [...foldBoard(own).tickets.values()], events: own, passes: [], behind: () => [] })
    expect(d).toMatchObject({ decisions: 0, questions: 1 })
    expect(d.text).toContain('- y/01: Held-out step 01.1 a: which?')
    expect(d.text).toContain(
      '## Held-out steps the judge rewrote or dropped\n\n- y/01 step 01.1 rewritten — rewritten: #tabs says "The Map tab opens the last card" — because\n- y/01 step 01.1 dropped — dropped\n',
    )
    expect(d.text).toContain('## Held-out steps the judge did not count against the code\n\n- y/01 step 01.1 test — test — because\n')
    expect(d.text).toContain('## Held-out product faults filed by a build\n\n- y/01 step 01.1 filed — product — because — follow-up y/02\n')
    // A product fault of the final run is in its group, not in this list.
    expect(d.text).not.toContain('01.1 product')
  })

  test('each test that was written again is listed with its result (#val-heldout-judge-wrong-test)', () => {
    const repaired = (step: string, result: string) => ev('ticket.step-repaired', { id: 'v/01', step, result, why: 'old label' })
    const own = [
      ev('ticket.planned', { id: 'v/01', run: 'v', file: 'f', title: 'List', blockedBy: [] }),
      repaired('01.1 a', 'pass'),
      repaired('01.2 b', 'fail'),
      repaired('01.3 c', 'not-run'),
    ]
    const d = digestOf({ run: 'v', tickets: [...foldBoard(own).tickets.values()], events: own, passes: [], behind: () => [] })
    expect(d.text).toContain(
      '## Held-out tests written again\n\n- v/01 step 01.1 a — green\n- v/01 step 01.2 b — still red\n- v/01 step 01.3 c — not run\n',
    )
  })

  test('a question that a later verdict replaced waits for no answer, and is still no decision (#val-heldout-own-leaves)', () => {
    const own = [
      ev('ticket.planned', { id: 'w/01', run: 'w', file: 'f', title: 'List', blockedBy: [] }),
      ev('ticket.decision', {
        id: 'w/01',
        decision: 'd1',
        question: 'Held-out step 01.1 a: which?',
        rule: 'which?',
        options: [],
        chosen: '',
        reason: 'two cards disagree',
        by: 'arbiter',
        source: 'heldout',
        cards: [],
        blocking: true,
      }),
      ev('ticket.decision.superseded', { id: 'w/01', decision: 'd1', why: 'a card settles it' }),
    ]
    const d = digestOf({ run: 'w', tickets: [...foldBoard(own).tickets.values()], events: own, passes: [], behind: () => [] })
    expect(d).toMatchObject({ decisions: 0, questions: 0 })
    expect(d.text).not.toContain('Questions only you can answer')
  })

  test('a ruling on a dispute is listed and counted, and marked as kept on the board (#build-dispute)', () => {
    const own = [
      ev('ticket.planned', { id: 'z/01', run: 'z', file: 'f', title: 'List', blockedBy: [] }),
      ev('ticket.decision', {
        id: 'z/01',
        decision: 'd1',
        question: 'Is the finding right?',
        rule: 'Waive the finding',
        options: [],
        chosen: 'Waive',
        reason: 'the builder read the cards right',
        by: 'arbiter',
        source: 'dispute',
        cards: [],
        waives: ['kid'],
      }),
    ]
    const d = digestOf({ run: 'z', tickets: [...foldBoard(own).tickets.values()], events: own, passes: [], behind: () => [] })
    expect(d.decisions).toBe(1)
    expect(d.text).toContain(
      '- z/01 d1: Waive the finding (the arbiter answered: Is the finding right?) — a ruling on a dispute, kept on the board',
    )
  })

  test('lists each own step that a green pass left not run after its extra try, and never one of a red pass (#val-heldout-notrun-before-merge)', () => {
    const d = digestOf({
      run: 'r',
      tickets,
      events,
      passes: [
        pass({ ticket: 'r/01', pass: 2, green: true, notRunSteps: ['01.3', '01.4'] }),
        pass({ ticket: 'r/02', pass: 1, green: false, notRunSteps: ['02.1'] }),
      ],
      behind: () => [],
    })
    expect(d.text).toContain('## Held-out steps not run before the merge')
    expect(d.text).toContain('- r/01 step 01.3 — pass 2\n- r/01 step 01.4 — pass 2')
    expect(d.text).not.toContain('r/02 step 02.1')
    expect(digestOf({ run: 'r', tickets, events, passes, behind: () => [] }).text).not.toContain('not run before the merge')
  })

  test('a quiet run: no held-out run, no decisions, nothing merged', () => {
    const d = digestOf({ run: 'q', tickets: [], events: [], passes: [], behind: () => [] })
    expect(d.text).toContain('Pipeline unstamped.')
    expect(d.text).toContain('## Decisions the agents made\n\nNone.')
    expect(d.text).toContain('No held-out run on the last merge.')
    expect(d.text).toContain('- cost per merged ticket: n/a')
    const green = digestOf({ run: 'q', tickets: [], events: [], passes: [], heldout: { id: 'x', green: true }, behind: () => [] })
    expect(green.text).toContain('Every step ran green on the last merge.')
  })
})

describe('the card review in the digest (#build-run-review)', () => {
  const ran: ReviewOutcome = {
    ran: true,
    result: {
      groups: [
        {
          title: 'Where data lives',
          cards: [
            { id: 'list-one-file', sentence: 'The list lives in one file per project.' },
            { id: 'backup-copy', sentence: '' },
          ],
        },
        { title: 'Naming', cards: [{ id: 'plain-names', sentence: 'Folders have plain names.' }] },
      ],
      notes: [
        { kind: 'merged', card: 'list-file', text: 'It repeated #list-one-file.' },
        { kind: 'moved', card: 'plain-names', text: 'From #kid to #root, because every part follows it.' },
        { kind: 'discarded', card: 'dup', text: 'Nothing in it was new.' },
        { kind: 'discarded', card: '', text: '' },
      ],
      unknown: ['backup-copy'],
    },
  }

  test('lists the cards in thematic groups, one sentence each, then what was merged, moved or discarded', () => {
    const text = reviewLines(ran).join('\n')
    expect(text).toContain('## Proposed cards, reviewed')
    expect(text.indexOf('### Where data lives')).toBeLessThan(text.indexOf('### Naming'))
    expect(text).toContain('- #list-one-file — The list lives in one file per project.')
    expect(text).toContain('- #backup-copy\n')
    expect(text).toContain('### Merged, moved or discarded')
    expect(text).toContain('- merged #list-file: It repeated #list-one-file.')
    expect(text).toContain('- moved #plain-names: From #kid to #root, because every part follows it.')
    expect(text).toContain('- discarded #dup: Nothing in it was new.')
    expect(text).toContain('- discarded\n')
    expect(text).toContain('Not found in the map, so check them: #backup-copy.')
  })

  test('a review with no merge, move or discard and every card found has no notes section', () => {
    const text = reviewLines({ ran: true, result: { groups: [{ title: 'One', cards: [{ id: 'a', sentence: 'A.' }] }], notes: [] } }).join(
      '\n',
    )
    expect(text).not.toContain('Merged, moved or discarded')
    expect(text).not.toContain('Not found in the map')
  })

  test('a review that did not run says so and lists no card; no review adds no section', () => {
    const text = reviewLines({ ran: false, why: 'its session ended: timeout' }).join('\n')
    expect(text).toContain('## Proposed cards, not reviewed')
    expect(text).toContain('The review did not run to an end: its session ended: timeout')
    expect(reviewLines(undefined)).toEqual([])
  })

  test('the digest puts the section after the questions and the parked tickets, before the decisions, and keeps every other section', () => {
    const d = digestOf({ run: 'q', tickets: [], events: [], passes: [], review: ran, behind: () => [] })
    expect(d.text.indexOf('## Proposed cards, reviewed')).toBeLessThan(d.text.indexOf('## Decisions the agents made'))
    expect(d.text).toContain('## Held-out evidence')
    expect(d.text).toContain('## Measures')
    const none = digestOf({ run: 'q', tickets: [], events: [], passes: [], behind: () => [] })
    expect(none.text).not.toContain('Proposed cards')
  })
})

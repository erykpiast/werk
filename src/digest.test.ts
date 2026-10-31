import { describe, expect, test } from 'bun:test'
import { foldBoard } from './board.ts'
import type { BoardEvent } from './board.ts'
import { digestOf } from './digest.ts'
import type { PassFacts } from './pipeline.ts'

let seq = 0
const ev = (type: string, payload: object): BoardEvent => ({ seq: ++seq, at: `2026-10-31T10:00:${String(seq).padStart(2, '0')}Z`, actor: 'agent', type: type as never, payload: payload as never })

describe('the run digest (#build-run-digest)', () => {
  const events = [
    ev('run.started', { run: 'r', pid: 1, stamp: { commit: 'abcdef1234567890', dirty: 'ff00ff00ff00' } }),
    ev('ticket.planned', { id: 'r/01', run: 'r', file: 'f', title: 'List', blockedBy: [] }),
    ev('ticket.planned', { id: 'r/02', run: 'r', file: 'f', title: 'Sort', blockedBy: [] }),
    ev('ticket.planned', { id: 'r/03', run: 'r', file: 'f', title: 'Share', blockedBy: ['r/02'] }),
    ev('ticket.build.ended', { id: 'r/01', loopRun: 'b1', result: 'green', costUsd: 2 }),
    ev('ticket.moved', { id: 'r/01', to: 'done' }),
    ev('ticket.build.ended', { id: 'r/02', loopRun: 'b2', result: 'cap', costUsd: 5 }),
    ev('ticket.moved', { id: 'r/02', to: 'blocked', reason: 'stuck: no progress', check: 'stuck' }),
    ev('ticket.decision', { id: 'r/01', decision: 'd1', question: 'Where?', rule: 'One file.', options: [{ label: 'One file', why: '' }], chosen: 'One file', reason: 'small', by: 'builder', source: 'builder', cards: [] }),
    ev('ticket.decision', { id: 'r/02', decision: 'd1', question: 'Which provider?', rule: 'Wait.', options: [], chosen: 'Wait', reason: 'no account', by: 'arbiter', source: 'grader', cards: [], blocking: true }),
    ev('ticket.decision.carded', { id: 'r/01', decision: 'd1', card: 'store-one-file' }),
  ]
  const tickets = [...foldBoard(events).tickets.values()]
  const pass = (o: Partial<PassFacts>): PassFacts => ({ ticket: 'r/01', loopRun: 'b', pass: 1, at: '2026-10-31T11:00:00Z', ms: 1, costUsd: 0, green: true, ...o })
  const passes = [
    // A pass of an older board's ticket with the same id: not this run's.
    pass({ ticket: 'r/01', green: false, at: '2026-10-01T00:00:00Z' }),
    pass({ ticket: 'r/01', green: true, masked: ['old test'] }),
    pass({ ticket: 'r/02', green: false, failureRecord: { class: 'code', charged: true, fingerprint: 'f', why: '' } }),
    pass({ ticket: 'r/02', green: false, rung: 'fresh', failureRecord: { class: 'env', charged: false, fingerprint: 'g', why: '' } }),
    pass({ ticket: 'other/01', green: false }),
  ]

  test('counts, questions first, parked with what waits, decisions with their cards, masked tests, measures', () => {
    const d = digestOf({ run: 'r', tickets, events, passes, heldout: { id: 'r/01', green: false, failed: ['01.1 shows'], binderErrors: ['01.2: no screen'] }, behind: (id) => (id === 'r/02' ? ['r/03'] : []) })
    expect(d).toMatchObject({ merged: 1, parked: 1, decisions: 2, questions: 1 })
    expect(d.text).toContain('1 merged, 1 parked, 1 waiting, 2 decisions made by agents, 1 open question. Cost $7.00. Pipeline abcdef12+ff00ff00ff00.')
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

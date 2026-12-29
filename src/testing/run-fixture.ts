/** A run that has used every part of the pipeline, as log events, for the tests of the run view. */
import { type BoardEvent, type BoardEventMap, type BoardEventType, foldBoard } from '../board.ts'
import type { EvidenceIndex, EvidenceState } from '../heldout-evidence.ts'
import type { PipelineEvent } from '../pipeline.ts'
import type { RunInput } from '../run-view.ts'

export const NOW = '2026-03-01T12:00:00.000Z'
export const at = (minute: number) => new Date(Date.parse('2026-03-01T08:00:00.000Z') + minute * 60_000).toISOString()

/** A log under construction: board events and pipeline events with rising numbers. */
export function logs() {
  const board: BoardEvent[] = []
  const events: PipelineEvent[] = []
  let seq = 0
  const b = <T extends BoardEventType>(minute: number, type: T, payload: BoardEventMap[T]) => {
    board.push({ seq: ++seq, at: at(minute), actor: 'agent', type, payload })
  }
  const p = (minute: number, type: 'step.started' | 'step.ended', payload: Record<string, unknown>) => {
    events.push({ seq: ++seq, at: at(minute), type, payload } as unknown as PipelineEvent)
  }
  /** One agent session: its start, and its end when `to` is given. */
  const session = (
    name: string,
    from: number | undefined,
    to: number | undefined,
    o: { ticket?: string; build?: string; pass?: number; file?: string; result?: string; cost?: number; error?: string } = {},
  ) => {
    const ref = {
      step: 'session',
      name,
      ticket: o.ticket ?? 'v0',
      build: o.build ?? 'v0@1',
      ...(o.pass ? { pass: o.pass } : {}),
    }
    if (from !== undefined) p(from, 'step.started', { ...ref, ...(o.file ? { file: o.file } : {}) })
    if (to !== undefined)
      p(to, 'step.ended', {
        ...ref,
        ms: (to - (from ?? to - 1)) * 60_000,
        result: o.result ?? 'ok',
        costUsd: o.cost ?? 1,
        turns: 3,
        ...(o.file ? { file: o.file } : {}),
        ...(o.error ? { error: o.error } : {}),
      })
  }
  return { board, events, b, p, session }
}

export const planned = (run: string, n: string, more: Partial<BoardEventMap['ticket.planned']> = {}) => ({
  id: `${run}/${n}`,
  run,
  file: `${n}.md`,
  title: `Ticket ${n}`,
  blockedBy: [],
  ...more,
})

export const step = (id: string, state: EvidenceState) => ({ id, ticket: 'v0/01', title: id, text: '', state, files: [] })

export function input(l: ReturnType<typeof logs>, more: Partial<RunInput> = {}): RunInput {
  return {
    run: 'v0',
    board: foldBoard(l.board),
    boardEvents: l.board,
    events: l.events,
    evidence: [],
    planCards: [],
    alive: (pid) => pid === 1,
    now: NOW,
    ...more,
  }
}

/** A run that has used every part of the pipeline, and runs now. */
export function busy() {
  const l = logs()
  const { b, p, session } = l
  b(0, 'plan.started', { run: 'v0', pid: 1 })
  session('spec-writer', 0, 2)
  session('outline-writer', 2, 3)
  session('body-writer-1', 3, 6)
  session('body-writer-2', 3, 7, { result: 'error', error: 'it stopped' })
  session('ticket-reviewer', 7, 9)
  b(9, 'plan.step', { run: 'v0', step: 'checks' })
  for (const n of ['01', '02', '03', '04']) b(10, 'ticket.planned', planned('v0', n, n === '04' ? { blockedBy: ['v0/03'] } : {}))
  b(11, 'plan.ended', { run: 'v0', result: 'ok', planned: ['v0/01', 'v0/02', 'v0/03', 'v0/04'] })
  b(12, 'gate.waiting', { run: 'v0', gate: 'G1', tip: 'a', reason: 'approve' })
  b(13, 'gate.passed', { run: 'v0', gate: 'G1', tip: 'a' })

  b(20, 'run.started', { run: 'v0', pid: 1 })
  session('pass-1', 20, 30, { ticket: 'v0/01', build: 'b1', pass: 1, cost: 4 })
  session('heldout-author-01', 20, 22, { ticket: 'v0/01', build: 'b1', file: 'x/heldout-author-01.jsonl', cost: 2 })
  session('overseer-1', 21, 21.5, { ticket: 'v0/01', build: 'b1' })
  b(31, 'ticket.moved', { id: 'v0/01', to: 'building' })
  b(32, 'ticket.moved', { id: 'v0/01', to: 'merging' })
  p(33, 'step.ended', { step: 'merge', ticket: 'v0/01', build: 'b1', ms: 42_000, result: 'ok' })
  b(33, 'ticket.merge', { id: 'v0/01', green: true, commit: 'abcdef12', cmd: 'make test', code: 0 })
  b(33, 'ticket.moved', { id: 'v0/01', to: 'done' })
  b(34, 'ticket.merge', { id: 'v0/02', green: false, detail: 'red', branch: 'x', conflict: true })
  b(35, 'run.full-suite', { run: 'v0', ticket: 'v0/01', commit: 'abcdef12', ms: 60_000, failed: ['make test'] })
  b(36, 'run.full-suite.started', { run: 'v0', ticket: 'v0/01', commit: 'abcdef12' })
  b(37, 'run.monitor', { run: 'v0', key: 'disk', text: 'The disk is full' })
  b(38, 'run.judged', { run: 'v0', key: 'flaky', why: 'it is flaky', ticket: 'v0/06', judged: { title: 'Fix it' } as never })
  b(38, 'run.judged', { run: 'v0', key: 'slow', why: 'no ticket can fix it', closed: true })
  b(39, 'ticket.decision', {
    id: 'v0/01',
    decision: 'd1',
    rule: 'Which port?',
    question: 'Which port?',
    by: 'builder',
    blocking: true,
  } as never)
  b(39, 'ticket.decision', { id: 'v0/01', decision: 'd2', rule: 'Which name?', question: 'Which name?', by: 'builder' } as never)
  b(40, 'ticket.decision.carded', { id: 'v0/01', decision: 'd2', card: 'names' })

  // Ticket 02 builds now, 03 is parked, 04 waits for 03.
  b(41, 'ticket.moved', { id: 'v0/02', to: 'building' })
  b(41, 'ticket.build.started' as 'ticket.build.ended', { id: 'v0/02', loopRun: 'r', pid: 1 } as never)
  session('pass-1', 42, undefined, { ticket: 'v0/02', build: 'b2', pass: 1 })
  session('overseer-2', 43, undefined, { ticket: 'v0/02', build: 'b2' })
  b(44, 'ticket.moved', { id: 'v0/03', to: 'blocked', reason: 'stuck here', check: 'stuck' })

  b(50, 'ticket.planned', planned('v0', '05', { followUpOf: 'v0/01', steps: ['01.1'] }))
  b(50, 'ticket.planned', planned('v0', '06', { monitor: 'flaky:a' }))
  b(50, 'ticket.planned', planned('v0', '07', { redMain: true }))
  b(50, 'ticket.planned', planned('v0', '08', { monitor: 'slow:make test' }))
  b(50, 'ticket.planned', planned('v0', '09', { rework: true }))
  b(50, 'ticket.planned', planned('v0', '10', { followUpOf: 'v0/01' }))
  b(50, 'ticket.moved', { id: 'v0/05', to: 'blocked', reason: 'red', check: 'stuck' })
  b(51, 'ticket.followup', { id: 'v0/01', class: 'build', found: 'review', why: 'wrong colour' })
  b(52, 'ticket.step-judged', { id: 'v0/01', step: '01.1', action: 'keep' as never, why: 'the product is wrong' })
  b(53, 'ticket.heldout', {
    id: 'v0/01',
    green: false,
    groups: [{ summary: 'one cause', steps: ['01.1 the list'], cause: 'product', why: 'the list is empty' }],
  })
  session('heldout-binder-final-1', 55, 56)
  session('heldout-binder-final-1-rebind', 57, 58)
  session('heldout-author-02', 54, 55, { file: 'x/heldout-author-rewrite-02.jsonl' })
  session('judge-final-01', 59, 60)
  session('judge-final-01-causes', 60, 61)
  session('card-reviewer', 61, 62)
  session('monitor-judge-1', 63, undefined, { build: 'b9' })
  b(64, 'run.digest', { run: 'v0', text: 'The digest', merged: 1, parked: 1, decisions: 2, questions: 1 })
  b(65, 'gate.waiting', { run: 'v0', gate: 'G2', tip: 'b', reason: 'approve the build' })
  return l
}

export const evidence: EvidenceIndex[] = [
  { label: 'final-1', startedAt: at(54), endedAt: at(56), steps: [step('01.1', 'fail'), step('01.2', 'pass')] },
  { label: 'final-2', startedAt: at(58), steps: [step('01.1', 'fail'), step('01.2', 'running'), step('01.3', 'waiting')] },
]

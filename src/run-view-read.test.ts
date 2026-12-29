/** The behaviours of the run view's reads. See #ui-board. */
import { afterAll, describe, expect, test } from 'bun:test'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { runReader } from './run-view-read.ts'

const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

const AT = '2026-03-01T08:00:00.000Z'
const lines = (list: unknown[]) => list.map((x) => `${JSON.stringify(x)}\n`).join('')
const reply = (result: string) =>
  lines([
    { type: 'system', subtype: 'init', model: 'claude-test' },
    { type: 'result', result },
  ])

/** A project with one run: a body writer, a reviewer, an overseer call and a builder. */
function project() {
  // The project is a folder of a scratch folder, so a test can put a file outside it.
  const root = mkdtempSync(join(tmpdir(), 'werk-run-view-'))
  dirs.push(root)
  const cwd = join(root, 'p')
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true })
    writeFileSync(join(cwd, path), text)
  }
  const board = '.werk/board.jsonl'
  const pipeline = '.werk/pipeline.jsonl'
  put(
    board,
    lines([
      {
        seq: 1,
        at: AT,
        actor: 'agent',
        type: 'ticket.planned',
        payload: { id: 'v0/01', run: 'v0', file: '01.md', title: 'One', blockedBy: [] },
      },
    ]),
  )
  let seq = 0
  const session = (name: string, file: string | undefined, ticket = 'v0') => ({
    seq: ++seq,
    at: AT,
    type: 'step.ended',
    payload: { step: 'session', name, ticket, build: 'b', ms: 1000, result: 'ok', costUsd: 2, ...(file ? { file } : {}) },
  })
  put(
    't/body.jsonl',
    lines([
      {
        type: 'assistant',
        message: { content: [{ type: 'tool_use', id: 'a', name: 'Write', input: { file_path: '/p/.werk/tickets/v0/01.md' } }] },
      },
    ]),
  )
  put('t/review.jsonl', reply('[{"text":"one"},{"text":"two"}]'))
  put('t/check-1.jsonl', reply('{"looping":false}'))
  put(
    pipeline,
    lines([
      session('body-writer-1', 't/body.jsonl'),
      session('ticket-reviewer', 't/review.jsonl'),
      session('overseer-1', 't/check-1.jsonl', 'v0/01'),
      session('pass-1', undefined, 'v0/01'),
      session('pass-2', '../outside.jsonl', 'v0/01'),
    ]),
  )
  const reader = runReader({ boardPath: join(cwd, board), pipelinePath: join(cwd, pipeline), cwd, alive: () => false })
  return { cwd, put, reader, pipeline: join(cwd, pipeline), session }
}

describe('the run view reads', () => {
  test('a run with no evidence, no spec and no transcript still has a map', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'werk-run-view-'))
    dirs.push(cwd)
    const reader = runReader({ boardPath: join(cwd, 'board.jsonl'), pipelinePath: join(cwd, 'pipeline.jsonl'), cwd, alive: () => false })
    expect(reader.runs()).toEqual([])
    expect(reader.map('v0').cost).toBe(0)
  })

  test('a log that grew is read again', () => {
    const p = project()
    expect(p.reader.runs()).toEqual(['v0'])
    const before = p.reader.map('v0').cost
    appendFileSync(p.pipeline, lines([p.session('pass-3', undefined, 'v0/01')]))
    expect(p.reader.map('v0').cost).toBe(before + 2)
  })

  test('a step table says what each session wrote, found and decided', () => {
    const p = project()
    expect(p.reader.step('v0', 'plan.bodies').sessions![0]!.wrote).toEqual(['v0/01'])
    expect(p.reader.step('v0', 'plan.review').sessions![0]!.findings).toBe(2)
    const calls = p.reader.step('v0', 'build.overseer').sessions!
    expect(calls[0]!.verdict).toMatchObject({ check: 'progress', verdict: 'moving' })
    expect(p.reader.step('v0', 'plan.spec').sessions).toEqual([])
    expect(p.reader.step('v0', 'build.merge').sessions).toBeUndefined()
  })

  test('the sessions of a ticket keep the overseer calls apart, and the cost holds both', () => {
    const out = project().reader.ticketSessions('v0', 'v0/01')
    expect(out.sessions.map((s) => s.name)).toEqual(['pass-1', 'pass-2'])
    expect(out.overseer).toEqual({ calls: 1, costUsd: 2 })
    expect(out.facts.cost).toBe(6)
  })

  test('one session comes with its log, and only a file inside the project is read', () => {
    const p = project()
    p.put('../outside.jsonl', reply('secret'))
    const all = p.reader.ticketSessions('v0', 'v0/01').sessions
    expect(p.reader.session('v0', all[1]!.id)!.transcript).toBeUndefined()
    expect(p.reader.session('v0', all[0]!.id)!.transcript).toBeUndefined()
    const [writer] = p.reader.step('v0', 'plan.review').sessions!
    expect(p.reader.session('v0', writer!.id)).toMatchObject({ session: { model: 'claude-test' }, transcript: { findings: [{}, {}] } })
    const [call] = p.reader.step('v0', 'build.overseer').sessions!
    expect(p.reader.session('v0', call!.id)!.verdict!.verdict).toBe('moving')
    expect(p.reader.session('v0', 999_999)).toBeUndefined()
  })

  test('the cards of the planner come from both decision files, each one time', () => {
    const p = project()
    p.put(
      '.werk/specs/v0.decisions.json',
      JSON.stringify([
        { id: 'c1', title: 'A', why: 'w', body: 'b' },
        { rule: 'B', reason: 'r' },
      ]),
    )
    p.put('.werk/specs/v0.ticket-decisions.json', JSON.stringify([{ id: 'c1', title: 'A' }, { id: 'c2' }]))
    expect(p.reader.step('v0', 'plan.cards').cards).toEqual([
      { id: 'c1', title: 'A', why: 'w', body: 'b' },
      { id: '', title: 'B', why: 'r' },
    ])
    p.put('.werk/specs/v0.decisions.json', 'broken')
    p.put('.werk/specs/v0.ticket-decisions.json', '{}')
    expect(p.reader.step('v0', 'plan.cards').cards).toEqual([])
  })

  test('the held-out runs are the final ones, oldest first, and a broken one is left out', () => {
    const p = project()
    const index = (label: string, at: string) => JSON.stringify({ label, startedAt: at, endedAt: at, steps: [] })
    p.put('.werk/heldout/v0/evidence/final-2/index.json', index('final-2', '2026-03-02T00:00:00.000Z'))
    p.put('.werk/heldout/v0/evidence/final-1/index.json', index('final-1', '2026-03-01T00:00:00.000Z'))
    p.put('.werk/heldout/v0/evidence/final-3/index.json', 'broken')
    p.put('.werk/heldout/v0/evidence/final-4/other.txt', '')
    p.put('.werk/heldout/v0/evidence/own-1/index.json', index('own-1', AT))
    expect(p.reader.step('v0', 'val.run').passes!.map((r) => r.label)).toEqual(['final-1', 'final-2'])
  })
})

describe('the final held-out run', () => {
  const index = (label: string, startedAt: string, state: string) =>
    JSON.stringify({
      label,
      startedAt,
      endedAt: startedAt,
      steps: [{ id: '01.1', ticket: 'v0/01', title: 't', text: '', state, files: [] }],
    })

  test("the newest pass is read, with the judge's second result in it, each step's history, and no other kind of run", () => {
    const p = project()
    const evidence = (label: string, startedAt: string, state: string) =>
      p.put(`.werk/heldout/v0/evidence/${label}/index.json`, index(label, startedAt, state))
    expect(p.reader.heldout('v0')).toBeUndefined()
    evidence('final-1', '2026-03-01T08:00:00.000Z', 'pass')
    evidence('final-2', '2026-03-01T09:00:00.000Z', 'fail')
    evidence('final-2-judged', '2026-03-01T09:30:00.000Z', 'pass')
    evidence('own-13-1', '2026-03-01T10:00:00.000Z', 'fail')
    evidence('final-3', '2026-03-01T11:00:00.000Z', 'not-run')
    expect(p.reader.heldout('v0')).toMatchObject({
      label: 'final-2',
      steps: [{ id: '01.1', state: 'pass', label: 'final-2-judged' }],
      history: { '01.1': [{ state: 'pass' }, { state: 'pass' }] },
    })
  })
})

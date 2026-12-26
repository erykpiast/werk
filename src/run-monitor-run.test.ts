import { describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appendBoard, foldBoard, readBoard } from './board.ts'
import type { BoardEvent, BoardEventMap } from './board.ts'
import { fold } from './fold.ts'
import { appendPipeline, readPipeline } from './pipeline.ts'
import { judgeFinding, lookAtRun, repairRedMain } from './run-monitor-run.ts'
import type { Monitor } from './run-monitor-run.ts'
import { fakeClaude, git, makeRepo } from './testing/fixture.ts'
import type { FakeRule } from './testing/fake-claude.ts'
import { checkTicketFile } from './ticket.ts'

const LIMIT = 300_000

/** The answer of a judging session that files a ticket. */
const verdict = (o: Record<string, unknown> = {}) =>
  JSON.stringify({
    file: true,
    why: 'the cause is in the tests',
    title: 'Run the command tests in the test process',
    cause: 'The command tests start the program for each command.',
    changes: ['Call the command entry inside the test.'],
    evidence: ['src/removal.test.ts: 67 s - 125 program starts'],
    criteria: [],
    ...o,
  })
/** A session that fails, so the program files its template. */
const BROKEN: FakeRule[] = [{ role: 'monitor-judge', exitCode: 1 }]
const answers = (...results: string[]): FakeRule[] =>
  results.map((result, i) => ({ role: 'monitor-judge', result, ...(i < results.length - 1 ? { times: 1 } : {}) }))

/** A project with a run that has one merged ticket, `r1/01`. `rules`: the judging sessions. */
function project(rules: FakeRule[] = BROKEN) {
  const cwd = makeRepo()
  const fake = fakeClaude(rules)
  mkdirSync(join(cwd, '.werk', 'tickets', 'r1'), { recursive: true })
  const boardPath = join(cwd, '.werk', 'board.jsonl')
  const pipelinePath = join(cwd, '.werk', 'pipeline.jsonl')
  const board = <T extends keyof BoardEventMap>(type: T, payload: BoardEventMap[T]) => appendBoard(type, payload, { path: boardPath })
  board('ticket.planned', { id: 'r1/01', run: 'r1', file: '.werk/tickets/r1/01.md', title: 'T', blockedBy: [] })
  board('ticket.merge', { id: 'r1/01', green: true, commit: 'c1' })
  for (const to of ['building', 'merging', 'done'] as const) board('ticket.moved', { id: 'r1/01', to })
  const m: Monitor = { cwd, run: 'r1', boardPath, pipelinePath, limitMs: LIMIT, graph: () => fold([]) }
  const full = (ms: number, commit = 'c1') =>
    board('run.full-suite', { run: 'r1', ticket: 'r1/01', commit, ms: 1, failed: [], checks: [{ cmd: 'make test', ms, ok: true }] })
  const done = () => ['make test', 'make lint', 'make lint']
  /** One look of the monitor, and the sessions it asks for. */
  const look = async (signal?: AbortSignal) => {
    const env = { PATH: process.env.PATH, FAKE_CLAUDE_SCRIPT: process.env.FAKE_CLAUDE_SCRIPT }
    Object.assign(process.env, { PATH: `${fake.bin}:${env.PATH}`, FAKE_CLAUDE_SCRIPT: fake.script })
    try {
      let cost = 0
      for (const finding of lookAtRun(m, done)) cost += await judgeFinding(m, finding, done, { silenceMs: 20_000, signal })
      return cost
    } finally {
      process.env.PATH = env.PATH
      if (env.FAKE_CLAUDE_SCRIPT === undefined) delete process.env.FAKE_CLAUDE_SCRIPT
      else process.env.FAKE_CLAUDE_SCRIPT = env.FAKE_CLAUDE_SCRIPT
    }
  }
  const state = () => foldBoard(readBoard(boardPath))
  const events = <T extends keyof BoardEventMap>(type: T) =>
    readBoard(boardPath)
      .filter((e): e is BoardEvent<T> => e.type === type)
      .map((e) => e.payload as BoardEventMap[T])
  const fileOf = (id: string) => readFileSync(join(cwd, state().tickets.get(id)!.file), 'utf8')
  const red = (o: { failed?: Array<{ cmd: string; tail: string }>; touches?: string[] } = {}) => {
    const failed = o.failed ?? [{ cmd: 'make test', tail: '(fail) the sum is wrong' }]
    return repairRedMain(m, {
      full: { run: 'r1', ticket: 'r1/01', commit: 'c1', ms: 1, failed: failed.map((c) => c.cmd) },
      failed,
      covered: ['r1/01'],
      ticket: { cites: [], touches: o.touches ?? ['sum'] },
    })
  }
  return { m, board, full, look, state, events, fileOf, red, pipelinePath, calls: fake.calls }
}

describe('the run monitor at work (#build-run-monitor)', () => {
  test('a slow check gets one ready ticket that follows no other, with the static checks of the run', async () => {
    const p = project()
    for (let i = 0; i < 5; i++) p.full(150_000)
    await p.look()
    await p.look()
    expect([...p.state().tickets.keys()]).toEqual(['r1/01', 'r1/02'])
    const t = p.state().tickets.get('r1/02')!
    expect(t).toMatchObject({ column: 'ready', monitor: 'slow-check:make test' })
    expect(t.followUpOf).toBeUndefined()
    expect(t.redMain).toBeUndefined()
    expect(p.fileOf('r1/02')).toContain('- `make test`\n- `make lint`\n')
    expect(p.events('ticket.revised')).toEqual([])
  })

  test('new times go into the ticket that waits to start', async () => {
    const p = project()
    for (let i = 0; i < 5; i++) p.full(150_000)
    await p.look()
    for (let i = 0; i < 3; i++) p.full(200_000)
    await p.look()
    expect(p.fileOf('r1/02')).toContain('takes a median of 200 s')
    expect(p.events('ticket.revised')).toEqual([
      { id: 'r1/02', title: 'Make `make test` take less than 120 s on the main line', blockedBy: [] },
    ])
  })

  test('what it tells goes to the board once, from the checks of the pipeline log', async () => {
    const p = project()
    appendPipeline(
      'step.ended',
      { build: 'b', ticket: 'r1/01', step: 'check', name: 'make test', ms: 5, result: 'ok', left: 3 },
      { path: p.pipelinePath },
    )
    await p.look()
    await p.look()
    expect(p.events('run.monitor')).toEqual([
      { run: 'r1', key: 'left:make test', text: '`make test` left 3 process(es) behind in r1/01. werk stopped them.' },
    ])
    expect(p.state().runs.get('r1')!.told).toHaveLength(1)
  })

  test('a red main line gets one ticket with the output, and new failures go into it while it waits', () => {
    const p = project()
    expect(p.red()).toBe('r1/02')
    expect(p.state().tickets.get('r1/02')).toMatchObject({ redMain: true, monitor: 'red-main', followUpOf: 'r1/01' })
    expect(p.fileOf('r1/02')).toContain('the sum is wrong')
    expect(p.red({ failed: [{ cmd: 'make e2e', tail: 'the page is blank' }] })).toBeUndefined()
    expect(p.fileOf('r1/02')).toContain('the page is blank')
    expect(p.events('ticket.planned')).toHaveLength(2)
    expect(p.events('ticket.revised')).toHaveLength(1)
  })

  test('a ticket that fails the ticket checks is parked on the board, told, and no second one is filed', async () => {
    const p = project()
    // A repair ticket with no module name fails its own checks.
    expect(p.red({ touches: [] })).toBe('r1/02')
    expect(p.state().tickets.get('r1/02')).toMatchObject({ column: 'blocked', heldBy: 'stuck', redMain: true, monitor: 'red-main' })
    expect(p.red({ touches: [] })).toBeUndefined()
    await p.look()
    expect(p.events('run.monitor').map((e) => e.key)).toEqual(['red-main:parked'])
    expect(readdirSync(join(p.m.cwd, '.werk', 'tickets', 'r1')).filter((f) => f.endsWith('.md'))).toEqual(['02.md'])
  })

  test('the flaky tests of the passes go into one ticket, and a test that is not on the main line waits', async () => {
    const p = project()
    // The main line holds one test file.
    writeFileSync(join(p.m.cwd, 'sum.test.ts'), "test('adds two numbers', () => {})\n")
    git(p.m.cwd, 'add', 'sum.test.ts')
    git(p.m.cwd, 'commit', '-q', '-m', 'a test')
    p.board('ticket.planned', { id: 'r1/02', run: 'r1', file: '.werk/tickets/r1/02.md', title: 'T2', blockedBy: [] })
    writeFileSync(join(p.m.cwd, '.werk', 'tickets', 'r1', '02.md'), 'title: T2\n')
    const pass = (ticket: string, tests: string[]) =>
      appendPipeline(
        'step.ended',
        {
          build: `b-${ticket}`,
          ticket,
          step: 'pass',
          pass: 1,
          ms: 1,
          result: 'green',
          pass_end: { green: true, flakyChecks: ['make test'], flakyTests: tests },
        },
        { path: p.pipelinePath },
      )
    pass('r1/02', ['sum > adds two numbers', 'sum > a test of this ticket'])
    await p.look()
    await p.look()
    const filed = p.state().tickets.get('r1/03')!
    expect(filed).toMatchObject({ column: 'ready', monitor: 'flaky-tests', followUpOf: 'r1/02' })
    expect(filed.redMain).toBeUndefined()
    expect(p.fileOf('r1/03')).toContain('sum > adds two numbers')
    expect(p.fileOf('r1/03')).not.toContain('a test of this ticket')
    expect(p.fileOf('r1/03')).toContain('- `make test`\n- `make lint`\n')
    expect(p.events('ticket.revised')).toEqual([])

    // The ticket merges, so its test is on the main line, and it goes into the one open ticket.
    p.board('ticket.merge', { id: 'r1/02', green: true, commit: 'c2' })
    await p.look()
    expect(p.fileOf('r1/03')).toContain('sum > a test of this ticket')
    expect(p.events('ticket.revised')).toMatchObject([{ id: 'r1/03', flaky: ['sum > adds two numbers', 'sum > a test of this ticket'] }])
    expect(p.events('ticket.planned')).toHaveLength(3)
  })

  test('a repair that is parked is told, and no second ticket is filed', () => {
    const p = project()
    const id = p.red()!
    p.board('ticket.moved', { id, to: 'blocked', reason: 'stuck: its cap', check: 'stuck' })
    expect(p.red()).toBeUndefined()
    expect(p.red()).toBeUndefined()
    expect(p.events('run.monitor').map((e) => e.key)).toEqual(['red-main:parked'])
    expect(p.events('ticket.planned')).toHaveLength(2)
  })
})

describe('the session that judges a finding (#build-run-monitor)', () => {
  const slowRun = (rules: FakeRule[]) => {
    const p = project(rules)
    for (let i = 0; i < 5; i++) p.full(150_000)
    return p
  }
  const sessions = (p: ReturnType<typeof project>) =>
    readPipeline(p.pipelinePath)
      .filter((e) => e.type === 'step.ended' && e.payload.step === 'session')
      .map((e) => e.payload)

  test('the ticket has the words of the agent, which read the last green output in a tree that goes away', async () => {
    const seen = join(mkdtempSync(join(tmpdir(), 'werk-judge-')), 'seen.txt')
    const p = project([{ role: 'monitor-judge', sh: [`cat monitor-evidence/green-run.txt > '${seen}'`], result: verdict(), costUsd: 0.4 }])
    mkdirSync(join(p.m.cwd, '.werk', 'runs', 'r1-main'), { recursive: true })
    writeFileSync(join(p.m.cwd, '.werk', 'runs', 'r1-main', 'c1-1.txt'), '(pass) removal > removes [6700.00ms]\n')
    for (let i = 0; i < 5; i++) {
      p.board('run.full-suite', {
        run: 'r1',
        ticket: 'r1/01',
        commit: 'c1',
        ms: 1,
        failed: [],
        checks: [{ cmd: 'make test', ms: 150_000, ok: true, file: '.werk/runs/r1-main/c1-1.txt' }],
      })
    }
    expect(await p.look()).toBe(0.4)
    expect(readFileSync(seen, 'utf8')).toContain('removal > removes')
    expect(p.state().tickets.get('r1/02')).toMatchObject({ column: 'ready', title: 'Run the command tests in the test process' })
    const text = p.fileOf('r1/02')
    expect(text).toContain('src/removal.test.ts: 67 s')
    expect(checkTicketFile('02.md', text).checks.filter((c) => !c.ok)).toEqual([])
    expect(p.events('run.judged')).toMatchObject([{ key: 'slow-check:make test', ticket: 'r1/02', why: 'the cause is in the tests' }])
    expect(sessions(p)).toMatchObject([{ name: 'monitor-judge-1', ticket: 'r1', result: 'ok', costUsd: 0.4 }])
    expect(p.calls()[0].argv.join(' ')).toContain('--tools Read,Grep,Glob')
    expect(existsSync(p.calls()[0].cwd)).toBe(false)
    expect(git(p.m.cwd, 'worktree', 'list').split('\n')).toHaveLength(1)

    // New times go into the waiting ticket, which keeps the words. No second session runs.
    for (let i = 0; i < 3; i++) p.full(200_000)
    await p.look()
    expect(p.fileOf('r1/02')).toContain('takes a median of 200 s')
    expect(p.fileOf('r1/02')).toContain('src/removal.test.ts: 67 s')
    expect(p.calls()).toHaveLength(1)
  })

  test('a session that fails leaves the finding on a ticket of the program, and tells why', async () => {
    const p = slowRun(BROKEN)
    await p.look()
    expect(p.state().tickets.get('r1/02')).toMatchObject({
      column: 'ready',
      title: 'Make `make test` take less than 120 s on the main line',
    })
    expect(p.events('run.monitor')).toMatchObject([{ key: 'unjudged:slow-check:make test' }])
    expect(p.events('run.monitor')[0].text).toContain('the session failed')
    expect(sessions(p)).toMatchObject([{ result: 'error' }])
  })

  test('words that name a path outside the evidence get one more try with no tools', async () => {
    const p = slowRun(answers(verdict({ cause: 'src/removal.test.ts starts the program.' }), verdict()))
    await p.look()
    expect(p.state().tickets.get('r1/02')).toMatchObject({ column: 'ready', title: 'Run the command tests in the test process' })
    expect(p.calls()).toHaveLength(2)
    expect(p.calls()[1].prompt).toContain('names file paths')
    expect(p.calls()[1].argv.join(' ')).not.toContain('Read')
    expect(sessions(p)).toHaveLength(2)
  })

  test('two answers that cannot be filed end in the ticket of the program', async () => {
    const p = slowRun(answers('I looked at the tests.'))
    await p.look()
    expect(p.calls()).toHaveLength(2)
    expect(p.state().tickets.get('r1/02')).toMatchObject({
      column: 'ready',
      title: 'Make `make test` take less than 120 s on the main line',
    })
    expect(p.events('run.monitor')[0].text).toContain('its answer cannot be filed')
  })

  test('a finding that no ticket can fix is told once, and not judged again in the run', async () => {
    const p = slowRun(answers('{"file": false, "why": "the machine ran three other builds"}'))
    await p.look()
    for (let i = 0; i < 5; i++) p.full(150_000)
    await p.look()
    expect([...p.state().tickets.keys()]).toEqual(['r1/01'])
    expect(p.calls()).toHaveLength(1)
    expect(p.events('run.judged')).toEqual([
      { run: 'r1', key: 'slow-check:make test', why: 'the machine ran three other builds', closed: true },
    ])
    expect(p.events('run.monitor').map((e) => e.text)).toEqual([
      'An agent judged `slow-check:make test` and filed no ticket: the machine ran three other builds',
    ])
  })

  test('a flaky test that the agent skips gets no ticket, now or later', async () => {
    const p = project(answers(verdict({ why: 'one test needs the network', skip: ['net > fetches'] })))
    git(p.m.cwd, 'commit', '-q', '--allow-empty', '-m', 'more')
    p.board('ticket.planned', { id: 'r1/02', run: 'r1', file: '.werk/tickets/r1/02.md', title: 'T2', blockedBy: [] })
    writeFileSync(join(p.m.cwd, '.werk', 'tickets', 'r1', '02.md'), 'title: T2\n')
    p.board('ticket.merge', { id: 'r1/02', green: true, commit: 'c2' })
    mkdirSync(join(p.m.cwd, '.werk', 'runs', 'r1-main'), { recursive: true })
    writeFileSync(
      join(p.m.cwd, '.werk', 'runs', 'r1-main', 'c1-1.txt'),
      'error: offline\n(fail) net > fetches [1ms]\n(fail) sum > adds [1ms]\n',
    )
    appendPipeline(
      'step.ended',
      {
        build: 'b',
        ticket: 'r1/02',
        step: 'pass',
        pass: 1,
        ms: 1,
        result: 'green',
        pass_end: { green: true, flakyChecks: ['make test'], flakyTests: ['net > fetches', 'sum > adds'] },
      },
      { path: p.pipelinePath },
    )
    await p.look()
    await p.look()
    expect(p.state().tickets.get('r1/03')).toMatchObject({ column: 'ready', monitor: 'flaky-tests', flaky: ['sum > adds'] })
    expect(p.fileOf('r1/03')).toContain('```\nsum > adds\n```')
    expect(p.calls()).toHaveLength(1)
    expect(p.calls()[0].prompt).toContain('monitor-evidence/red-1.txt')
    expect(p.events('run.judged')).toMatchObject([{ ticket: 'r1/03', skipped: ['net > fetches'] }])
    expect(p.events('run.monitor').map((e) => e.key)).toEqual(['dropped:flaky-tests:net > fetches'])
  })

  test('a stopped session files nothing, and the next look finds the same signal', async () => {
    const p = slowRun(answers(verdict()))
    await p.look(AbortSignal.abort())
    expect([...p.state().tickets.keys()]).toEqual(['r1/01'])
    expect(p.events('run.judged')).toEqual([])
    await p.look()
    expect(p.state().tickets.get('r1/02')).toMatchObject({ column: 'ready' })
  })

  test('a red main line gets its ticket with no session', () => {
    const p = project()
    expect(p.red()).toBe('r1/02')
    expect(p.calls()).toEqual([])
  })
})

// The behaviours of a replay run (#ms-replay), with the fake agent: what breaks the comparison,
// or the project, if it is wrong.
import { afterEach, describe, expect, test } from 'bun:test'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { runHeldout } from './heldout.ts'
import { readPipeline } from './pipeline.ts'
import { inProject } from './project.ts'
import { DEFAULT_SETTINGS, type ReplayTicket, type Variant } from './replay.ts'
import { buildOptionsOf, runReplay } from './replay-run.ts'
import { readSet, ticketForSet } from './replay-set.ts'
import { fakeClaude, git, MAKEFILE, makeRepo, planTicket, readJsonl, writeLog } from './testing/fixture.ts'
import { JUDGES, SPEC, ticket } from './testing/samples.ts'
import type { FakeRule } from './testing/fake-claude.ts'

const GREEN: FakeRule[] = [...JUDGES, { match: 'You are pass 1 of', files: { 'done.txt': 'ok\n' } }]
const NEVER: FakeRule[] = [...JUDGES, { match: 'You are pass', result: 'nothing done' }]

const FAST: Variant = {
  name: 'fast',
  at: '2026-12-01T00:00:00.000Z',
  settings: { ...DEFAULT_SETTINGS, cap: 2, passTimeoutSec: 20, silenceSec: 5, checkTimeoutSec: 20, asks: false },
}

const saved: Record<string, string | undefined> = {}
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})

/** A project whose map and code share one repository, as the build tests have it. */
function project() {
  const repo = realpathSync(makeRepo({ Makefile: MAKEFILE }))
  writeLog(repo, [
    { id: 'root', body: 'The root decision.' },
    { id: 'kid', parent: 'root', dependsOn: ['base'], body: 'Kid body.' },
    { id: 'base', body: 'Base body.' },
  ])
  const start = git(repo, 'rev-parse', 'main')
  // The main line moves on after the start: an attempt must not see this commit.
  writeFileSync(join(repo, 'later.txt'), 'later\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'later work')
  return { repo, start }
}

function entry(start: string, o: Partial<ReplayTicket> = {}): ReplayTicket {
  return {
    ticket: 'r1/01',
    run: 'r1',
    title: 'List',
    source: 'board',
    start,
    merge: start,
    logSeq: 3,
    text: ticket({ title: 'List', cites: 'kid', stories: '2' }),
    spec: SPEC,
    steps: {},
    size: 1,
    at: '2026-12-01T00:00:00.000Z',
    ...o,
  }
}

async function replay(repo: string, rules: FakeRule[], o: Partial<Parameters<typeof runReplay>[0]> & { tickets: ReplayTicket[] }) {
  const fake = fakeClaude(rules)
  const env: Record<string, string> = {
    PATH: `${fake.bin}:${process.env.PATH}`,
    FAKE_CLAUDE_SCRIPT: fake.script,
    WERK_LOG: join(repo, '.werk', 'log.jsonl'),
    WERK_BOARD: join(repo, '.werk', 'board.jsonl'),
    WERK_PIPELINE: join(repo, '.werk', 'pipeline.jsonl'),
  }
  for (const k of Object.keys(env)) if (!(k in saved)) saved[k] = process.env[k]
  Object.assign(process.env, env)
  const dir = mkdtempSync(join(tmpdir(), 'werk-replay-runs-'))
  const out = await inProject(repo, () => runReplay({ replay: 'fast-1', variant: FAST, attempts: 3, repo, dir, ...o }))
  return { out, dir, fake }
}

describe('a replay run', () => {
  test('builds each ticket the given number of times and records each attempt in the pipeline log, tagged', async () => {
    const { repo, start } = project()
    const { out } = await replay(repo, GREEN, { tickets: [entry(start)] })
    expect(out.map((r) => [r.ticket, r.attempt, r.result, r.passes])).toEqual([
      ['r1/01', 1, 'green', 1],
      ['r1/01', 2, 'green', 1],
      ['r1/01', 3, 'green', 1],
    ])
    const records = readPipeline(join(repo, '.werk', 'pipeline.jsonl'))
    expect(records.map((e) => e.type)).toEqual(['replay.attempt', 'replay.attempt', 'replay.attempt'])
    for (const r of out) {
      expect(r).toMatchObject({ replay: 'fast-1', variant: 'fast', settings: FAST.settings, start, fails: 0, byCause: {} })
      // A builder session, a grader and a final review, at the fake's 0.01 each.
      expect(r.costUsd).toBeCloseTo(0.03, 5)
      expect(r.stages).toMatchObject({ build: 0.01, grader: 0.01 })
    }
  })

  test('builds from the starting commit and never merges: the main line, the board and the branches stay as they were', async () => {
    const { repo, start } = project()
    const main = git(repo, 'rev-parse', 'main')
    const branches = git(repo, 'branch', '--list')
    const { out } = await replay(repo, GREEN, { tickets: [entry(start)], attempts: 1 })
    const [r] = out
    expect(git(repo, 'rev-parse', `${r.commit}~1`)).toBe(start)
    expect(git(repo, 'show', `${r.commit}:done.txt`)).toBe('ok')
    expect(() => git(repo, 'show', `${r.commit}:later.txt`)).toThrow()
    expect(git(repo, 'rev-parse', 'main')).toBe(main)
    expect(git(repo, 'branch', '--list')).toBe(branches)
    expect(git(repo, 'worktree', 'list').split('\n')).toHaveLength(1)
    // The project has no board: every board event went to the attempt's own folder.
    expect(existsSync(join(repo, '.werk', 'board.jsonl'))).toBe(false)
    expect(readJsonl(join(r.dir, '.werk', 'board.jsonl')).some((e) => e.type === 'ticket.build.ended')).toBe(true)
  })

  test("an attempt's steps stay in its own pipeline log, so no production measure counts a replay", async () => {
    const { repo, start } = project()
    const { out } = await replay(repo, GREEN, { tickets: [entry(start)], attempts: 1 })
    const own = readPipeline(join(out[0].dir, '.werk', 'pipeline.jsonl'))
    expect(own.some((e) => e.type === 'step.ended')).toBe(true)
    expect(readPipeline(join(repo, '.werk', 'pipeline.jsonl')).every((e) => e.type === 'replay.attempt')).toBe(true)
  })

  test('the attempt reads the map only up to the frozen line', async () => {
    const { repo, start } = project()
    appendFileSync(
      join(repo, '.werk', 'log.jsonl'),
      JSON.stringify({
        seq: 99,
        at: '2026-12-01T00:00:00.000Z',
        actor: 'agent',
        type: 'node.added',
        payload: { id: 'late', kind: 'card', title: 'late' },
      }) + '\n',
    )
    const { out } = await replay(repo, GREEN, { tickets: [entry(start, { logSeq: 9 })], attempts: 1 })
    const copy = readJsonl(join(out[0].dir, '.werk', 'log.jsonl'))
    expect(copy.every((e) => e.seq <= 9)).toBe(true)
    expect(copy.some((e) => e.payload?.id === 'late')).toBe(false)
  })

  test('a green attempt is checked against the held-out set on its own candidate; each red step is an escape', async () => {
    const { repo, start } = project()
    const calls: Parameters<typeof runHeldout>[1][] = []
    const heldout: typeof runHeldout = async (_cwd, o) => {
      calls.push(o)
      return { verdicts: o.steps.map((s, i) => ({ id: s.id, result: i === 0 ? 'fail' : 'pass', detail: '' })), costUsd: 0.5, reused: 0 }
    }
    const steps = { '00': 'Given an earlier ticket\nThen it still works', '01': 'Given a list\nThen it shows' }
    // A follow-up ticket has no own-steps gate, so only the check after the build runs.
    const { out } = await replay(repo, GREEN, { tickets: [entry(start, { steps, followUpOf: 'r1/00' })], attempts: 1, deps: { heldout } })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ tip: out[0].commit, run: 'r1', unmerged: [] })
    expect(calls[0].steps.map((s) => s.id)).toEqual(['00.1', '01.1'])
    expect(out[0].escapes).toEqual({ heldout: 1, failed: ['00.1'], notRun: 0 })
  })

  test('an attempt that does not end green runs no held-out step and records no escapes', async () => {
    const { repo, start } = project()
    let ran = 0
    const heldout: typeof runHeldout = async () => {
      ran++
      return { verdicts: [], costUsd: 0, reused: 0 }
    }
    const { out } = await replay(repo, NEVER, {
      tickets: [entry(start, { steps: { '01': 'Given x' }, followUpOf: 'r1/00' })],
      attempts: 1,
      deps: { heldout },
    })
    expect(out[0].result).toBe('cap')
    expect(out[0].escapes).toBeNull()
    expect(out[0].fails).toBe(2)
    expect(ran).toBe(0)
  })

  test('a starting commit the target lacks ends the attempt as an error, recorded, and the run goes on', async () => {
    const { repo, start } = project()
    const { out } = await replay(repo, GREEN, { tickets: [entry('f'.repeat(40), { ticket: 'r1/01' })], attempts: 1 })
    expect(out[0]).toMatchObject({ result: 'error', passes: 0, escapes: null })
    expect(out[0].error).toContain('could not make the start branch')
    expect(git(repo, 'branch', '--list')).not.toContain('werk-replay')
    void start
  })

  test('a stop before an attempt ends the run with what it recorded', async () => {
    const { repo, start } = project()
    const stop = new AbortController()
    stop.abort()
    const { out } = await replay(repo, GREEN, { tickets: [entry(start)], signal: stop.signal })
    expect(out).toEqual([])
    expect(readPipeline(join(repo, '.werk', 'pipeline.jsonl'))).toEqual([])
  })
})

describe('buildOptionsOf', () => {
  test('gives the build only the settings it already takes', () => {
    const probe = { tree: () => [], cpu: () => 0 } as unknown as Parameters<typeof buildOptionsOf>[1]
    const o = buildOptionsOf({ ...DEFAULT_SETTINGS, moneyCeilingUsd: 4, finalGates: ['review'] }, probe)
    expect(o).toMatchObject({ cap: 10, passTimeoutMs: 600_000, silenceMs: 60_000, checkTimeoutMs: 300_000, moneyCeilingUsd: 4 })
    expect(o.overseer).toMatchObject({
      asks: true,
      progressMs: 300_000,
      classifyTimeoutMs: 60_000,
      inflight: { flatMs: 60_000, everyMs: 5000 },
    })
    expect(o.finalGates).toHaveLength(1)
    expect(buildOptionsOf(DEFAULT_SETTINGS)).not.toHaveProperty('finalGates')
    expect(buildOptionsOf(DEFAULT_SETTINGS).overseer).not.toHaveProperty('inflight')
  })
})

describe('a ticket joins the replay set', () => {
  function finished() {
    const { repo } = project()
    const merge = git(repo, 'rev-parse', 'main')
    const id = planTicket(repo, { text: ticket({ title: 'List', cites: 'kid', stories: '2' }), spec: SPEC })
    const earlier = planTicket(repo, { num: '00', text: ticket({ title: 'Earlier', cites: 'kid', stories: '1' }) })
    const board = join(repo, '.werk', 'board.jsonl')
    const add = (seq: number, at: string, type: string, payload: unknown) =>
      appendFileSync(board, JSON.stringify({ seq, at, actor: 'agent', type, payload }) + '\n')
    add(8, '2026-10-01T10:30:00.000Z', 'ticket.moved', { id, to: 'building' })
    add(9, '2026-10-01T10:31:00.000Z', 'ticket.moved', { id, to: 'merging' })
    add(10, '2026-10-01T11:00:00.000Z', 'ticket.merge', { id: earlier, green: true, commit: git(repo, 'rev-parse', 'main~1') })
    add(11, '2026-10-01T12:00:00.000Z', 'ticket.merge', { id, green: true, commit: merge })
    add(12, '2026-10-01T12:00:01.000Z', 'ticket.moved', { id, to: 'done' })
    const steps = join(repo, '.werk', 'heldout', 'r1')
    mkdirSync(steps, { recursive: true })
    writeFileSync(join(steps, '01.steps.md'), 'Given a list\nThen it shows\n')
    writeFileSync(join(steps, '00.steps.md'), 'Given earlier\nThen it works\n')
    writeFileSync(join(steps, '02.steps.md'), 'Given a later ticket\n')
    for (const [k, v] of Object.entries({ WERK_LOG: join(repo, '.werk', 'log.jsonl'), WERK_BOARD: board })) {
      if (!(k in saved)) saved[k] = process.env[k]
      process.env[k] = v
    }
    return { repo, id, merge }
  }

  test('frozen with its text, spec, the steps of its run merged before it, the map line and its starting commit', () => {
    const { repo, id, merge } = finished()
    const t = inProject(repo, () => ticketForSet({ ticket: id, repo }))
    expect(t).toMatchObject({ ticket: 'r1/01', run: 'r1', title: 'List', source: 'board', merge, logSeq: 5, spec: SPEC, size: 1 })
    expect(Object.keys(t.steps).sort()).toEqual(['00', '01'])
    expect(t.text).toContain('List')
    // A fast-forward: the merge commit is "later work", which names no ticket, so it is its own start.
    expect(t.start).toBe(merge)
    expect(inProject(repo, () => ticketForSet({ ticket: id, repo, start: 'main~1' })).start).toBe(git(repo, 'rev-parse', 'main~1'))
    expect(inProject(repo, () => readSet())).toEqual({ tickets: [] })
  })

  test('refuses a ticket that is not done, one with no green merge, a start the target lacks, and a card the map lost', () => {
    const { repo, id } = finished()
    expect(() => inProject(repo, () => ticketForSet({ ticket: 'r1/00', repo }))).toThrow(
      'r1/00 is in ready; the replay set takes finished tickets only',
    )
    expect(() => inProject(repo, () => ticketForSet({ ticket: 'r1/77', repo }))).toThrow('no ticket r1/77')
    expect(() => inProject(repo, () => ticketForSet({ ticket: id, repo, start: 'nope' }))).toThrow(
      'the target repository has no commit nope',
    )
    writeFileSync(
      join(repo, '.werk', 'log.jsonl'),
      readFileSync(join(repo, '.werk', 'log.jsonl'), 'utf8')
        .split('\n')
        .filter((l) => !l.includes('"id":"kid"'))
        .join('\n'),
    )
    expect(() => inProject(repo, () => ticketForSet({ ticket: id, repo }))).toThrow('cites cards the map no longer holds: kid')
  })
})

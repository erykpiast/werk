import { describe, expect, test } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ProcessProbe } from './overseer.ts'
import { fakeClaude, git, makeRepo, readJsonl, runCli } from './testing/fixture.ts'

// #how-pipeline-seam: the loop is tested at its command line, with a scripted fake agent.
describe('werk loop', () => {
  test('runs fresh passes until the checks are green, one commit per pass', async () => {
    const repo = makeRepo()
    const fake = fakeClaude([
      { match: 'You are pass 1 of', result: 'did nothing yet' },
      { match: 'You are pass 2 of', files: { 'done.txt': 'ok\n' } },
    ])
    const r = await runCli(repo, fake, ['loop', 'make done.txt', '--check', 'test -f done.txt', '--cap', '3', '--run', 'L1'])
    expect(r.code).toBe(0)
    const out = JSON.parse(r.stdout)
    expect(out.green).toBe(true)
    expect(out.passes).toBe(2)
    expect(git(repo, 'log', '--format=%s', 'werk-loop/L1').split('\n').slice(0, 2)).toEqual([
      'werk loop L1: pass 2',
      'werk loop L1: pass 1',
    ])
    expect(git(repo, 'show', 'werk-loop/L1:done.txt')).toBe('ok')
    const records = readJsonl(join(repo, '.werk', 'runs', 'L1.jsonl'))
    expect(records.map((x) => x.green)).toEqual([false, true])
    // The second pass is told what failed, and nothing else carries over.
    const prompts = fake.calls().map((c) => c.prompt)
    expect(prompts[1]).toContain('Command: `test -f done.txt`')
    // Each session's event stream is kept, one event per line.
    const events = readJsonl(join(repo, '.werk', 'runs', 'L1', 'pass-1.jsonl'))
    expect(events.at(-1).type).toBe('result')
  })

  test('stops at the cap and keeps the branch', async () => {
    const repo = makeRepo()
    const fake = fakeClaude([{ result: 'no luck' }])
    const r = await runCli(repo, fake, ['loop', 'never', '--check', 'false', '--cap', '2', '--run', 'L2'])
    const out = JSON.parse(r.stdout)
    expect(out.green).toBe(false)
    expect(out.passes).toBe(2)
    expect(git(repo, 'rev-parse', '--verify', 'werk-loop/L2')).toMatch(/^[0-9a-f]{40}$/)
    // The worktree goes, the branch stays.
    expect(git(repo, 'worktree', 'list').split('\n')).toHaveLength(1)
  })
})

// #ms-fail-cause: a check that could not judge the code says so itself, with no judgement.
describe('runCheck', () => {
  const quiet = () => 0
  const busy = () => 1

  test('a check that exits leaves no process of its group behind, an orphaned grandchild included (#build-check-reap)', async () => {
    const { runCheck } = await import('./loop.ts')
    const cwd = makeRepo()
    // The grandchild outlives its parent, the way a watcher started by a test does.
    // An odd duration, so no other test's process matches it.
    const r = await runCheck(cwd, '(sh -c "sleep 41.37" &) ; echo started')
    expect(r.ok).toBe(true)
    await new Promise((res) => setTimeout(res, 200))
    const left = Bun.spawnSync(['pgrep', '-f', 'sleep 41.37']).stdout.toString().trim()
    expect(left).toBe('')
  })

  test('a check that reaches its limit on a busy machine runs another round, and on a quiet one it ends (#build-check-load-limit)', async () => {
    const { runCheck } = await import('./loop.ts')
    const cwd = makeRepo()
    // Takes 250 ms against a limit of 100 ms: two rounds are not enough, a third is.
    const slow = await runCheck(cwd, 'sleep 0.25', 100, undefined, {}, busy)
    expect([slow.ok, slow.infra]).toEqual([true, undefined])
    expect((await runCheck(cwd, 'sleep 0.25', 100, undefined, {}, quiet)).infra).toBe('killed after 100ms')
  })

  test('a stuck check on a busy machine ends after three rounds of its limit (#build-check-load-limit)', async () => {
    const { runCheck } = await import('./loop.ts')
    const r = await runCheck(makeRepo(), 'sleep 5', 100, undefined, {}, busy)
    expect(r.infra).toBe('killed after 300ms')
  })

  test('a check never sees the map or the board of the project that runs it', async () => {
    const { runCheck } = await import('./loop.ts')
    const r = await runCheck(makeRepo(), 'test -z "$WERK_LOG" && test -z "$WERK_BOARD"')
    expect(r.ok).toBe(true)
  })

  test('a check inherits no werk setting of the process that runs it, only what the run passes (#build-check-env)', async () => {
    const { runCheck } = await import('./loop.ts')
    const was = { dev: process.env.WERK_DEV, convo: process.env.WERK_CONVO }
    try {
      process.env.WERK_DEV = '1'
      process.env.WERK_CONVO = 'v0-6'
      const r = await runCheck(makeRepo(), 'test -z "$WERK_DEV" && test -z "$WERK_CONVO" && test "$WERK_BASE" = /b', 5000, undefined, {
        WERK_BASE: '/b',
      })
      expect(r.ok).toBe(true)
    } finally {
      for (const [name, value] of [
        ['WERK_DEV', was.dev],
        ['WERK_CONVO', was.convo],
      ] as const)
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
    }
  })

  test('a missing command, an unrunnable one, and a timeout are check infra; a plain red and a stop are not', async () => {
    const { runCheck } = await import('./loop.ts')
    const cwd = makeRepo()
    expect((await runCheck(cwd, 'no-such-command-werk')).infra).toBe('command not found')
    expect((await runCheck(cwd, 'touch x.sh && ./x.sh')).infra).toBe('command not executable')
    expect((await runCheck(cwd, 'sleep 5', 100, undefined, {}, quiet)).infra).toBe('killed after 100ms')
    const red = await runCheck(cwd, 'exit 1')
    expect([red.ok, red.infra]).toEqual([false, undefined])
    const stop = new AbortController()
    setTimeout(() => stop.abort(), 50)
    expect((await runCheck(cwd, 'sleep 5', 10_000, stop.signal)).infra).toBeUndefined()
  })
})

describe('runCheck: the hard limits (#build-check-time-hard)', () => {
  const quiet = () => 0
  const busy = () => 1
  /** A repo whose `make test` and `make lint` run `recipe`. */
  const withMake = (recipe: string) => {
    const cwd = makeRepo()
    writeFileSync(join(cwd, 'Makefile'), `test:\n\t@${recipe}\nlint:\n\t@${recipe}\n`)
    return cwd
  }

  test('a test check ends at its limit on a busy machine too, and a static check gets more rounds', async () => {
    const { runCheck } = await import('./loop.ts')
    const cwd = withMake('sleep 1')
    const test = await runCheck(cwd, 'make test', 400, undefined, {}, busy)
    expect([test.ok, test.infra, test.limit]).toEqual([false, 'killed after 400ms', true])
    // Three rounds of 600 ms hold the 1 s recipe.
    expect((await runCheck(cwd, 'make lint', 600, undefined, {}, busy)).ok).toBe(true)
    // A run that judges no builder's work asks for the rounds (the base run).
    expect((await runCheck(cwd, 'make test', 600, undefined, {}, busy, { extend: true })).ok).toBe(true)
  })

  test('one unit test has the same limit on a quiet and a busy machine, unless the person sets one', async () => {
    const { runCheck, testLimitMs } = await import('./loop.ts')
    const cwd = makeRepo()
    for (const load of [quiet, () => 9])
      expect((await runCheck(cwd, 'echo $WERK_TEST_TIMEOUT_MS', 5000, undefined, {}, load)).output?.trim()).toBe('15000')
    const was = process.env.WERK_TEST_TIMEOUT_MS
    try {
      process.env.WERK_TEST_TIMEOUT_MS = '42000'
      expect(testLimitMs()).toBe(42_000)
      expect((await runCheck(cwd, 'echo $WERK_TEST_TIMEOUT_MS', 5000, undefined, {}, busy)).output?.trim()).toBe('42000')
    } finally {
      if (was === undefined) delete process.env.WERK_TEST_TIMEOUT_MS
      else process.env.WERK_TEST_TIMEOUT_MS = was
    }
  })
})

describe('runCheck: a check that is silent and idle ends early (#build-check-silent)', () => {
  const run = async (cmd: string, o: { silenceMs: number; probe?: ProcessProbe }) => {
    const { runCheck } = await import('./loop.ts')
    return runCheck(makeRepo(), cmd, 30_000, undefined, {}, () => 0, o)
  }

  test('no output and no CPU for the silence limit ends the check, long before its time limit', async () => {
    const r = await run('echo started; sleep 20', { silenceMs: 500 })
    expect([r.ok, r.infra, r.limit]).toEqual([false, 'killed after 500ms with no output and no processor use', true])
    expect(r.output).toContain('started')
    expect(r.ms).toBeLessThan(10_000)
  })

  test('a silent check that uses the processor is healthy, and runs to its end', async () => {
    const r = await run(`${process.execPath} -e 'const end = Date.now() + 2500; while (Date.now() < end) {}'`, { silenceMs: 1000 })
    expect([r.ok, r.infra]).toEqual([true, undefined])
  })

  test('an idle check that keeps writing is not stopped', async () => {
    const r = await run('for i in 1 2 3 4 5; do echo $i; sleep 0.4; done', { silenceMs: 1200 })
    expect([r.ok, r.infra]).toEqual([true, undefined])
  })

  test('a silence limit of 0 turns the rule off, and a failed read of the processes stops nothing', async () => {
    expect((await run('sleep 1', { silenceMs: 0 })).ok).toBe(true)
    let reads = 0
    const blind: ProcessProbe = {
      sample: async () => {
        reads++
        return { cpuMs: 0, pids: [], error: 'ps is gone' }
      },
    }
    expect((await run('sleep 1', { silenceMs: 300, probe: blind })).ok).toBe(true)
    expect(reads).toBeGreaterThan(0)
  })
})

import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { authorSteps, BINDER_MS_PER_STEP, baseRefusal, binderTimeoutMs, dropSetup, runHeldout, stepsFile } from './heldout.ts'
import type { Step } from './heldout.ts'
import { heldoutDir, keptDir, stepPrint } from './heldout-text.ts'
import { fakeClaude, git, makeRepo } from './testing/fixture.ts'
import type { FakeRule } from './testing/fake-claude.ts'
import type { ParsedTicket } from './ticket.ts'

const PATH = process.env.PATH
let sessionDir: string

function use(rules: FakeRule[]) {
  const fake = fakeClaude(rules)
  process.env.PATH = `${fake.bin}:${PATH}`
  process.env.FAKE_CLAUDE_SCRIPT = fake.script
  return fake
}

afterAll(() => {
  process.env.PATH = PATH
  delete process.env.FAKE_CLAUDE_SCRIPT
})

beforeEach(() => {
  sessionDir = mkdtempSync(join(tmpdir(), 'werk-heldout-sessions-'))
})

const TICKET: ParsedTicket = {
  file: '01.md',
  num: 1,
  title: 'List',
  cites: ['kid'],
  blockedBy: [],
  stories: [1],
  touches: ['list'],
  whatToBuild: 'List, end to end.',
  acceptance: ['It works'],
  checks: [],
  namesFiles: false,
}
const LIMITS = { timeoutMs: 20_000, silenceMs: 5000 }
const STEPS: Step[] = [
  { id: '01.1', ticket: 'r1/01', text: 'Scenario: one\nGiven a\nWhen b\nThen c' },
  { id: '01.2', ticket: 'r1/01', text: 'Scenario: two\nGiven d\nWhen e\nThen f' },
]

/** A repository with a main line to bind against. */
function runRepo() {
  return makeRepo({ 'app.txt': 'the app\n' })
}

describe('the step author (#val-heldout-steps)', () => {
  test('an answer with no scenario writes no file and reports an error', async () => {
    const repo = makeRepo()
    const fake = use([{ match: 'You are the step author', result: 'I would test that the list works.' }])
    const out = await authorSteps(repo, {
      ...LIMITS,
      run: 'r1',
      ticketId: 'r1/01',
      sessionDir,
      brief: { ticket: TICKET, stories: [], cards: [] },
    })
    expect(out).toEqual({ count: 0, error: 'the step author wrote no Given/When/Then scenario', costUsd: 0.01 })
    expect(existsSync(stepsFile(repo, 'r1', 'r1/01'))).toBe(false)
    expect(fake.calls()).toHaveLength(1)
  })
})

describe('the binder (#val-heldout-binder)', () => {
  test('a copy of the bound tests is kept for a person, and never reaches the main line', async () => {
    const repo = runRepo()
    const tip = git(repo, 'rev-parse', 'main')
    use([
      {
        match: 'You are the binder',
        files: { '.werk-heldout/list.test.ts': 'test code\n', '.werk-heldout/deep/kept.test.ts': 'more test code\n' },
        result: JSON.stringify([
          { id: '01.1', result: 'pass', detail: 'ok' },
          { id: '01.2', result: 'fail', detail: 'gone' },
        ]),
      },
    ])
    const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: STEPS, sessionDir, label: 'after-01' })
    expect(out.verdicts.map((v) => v.result)).toEqual(['pass', 'fail'])
    expect(out.bound).toBe(join(repo, '.werk', 'heldout', 'r1', 'bound', 'after-01'))
    expect(readFileSync(join(out.bound!, 'list.test.ts'), 'utf8')).toBe('test code\n')
    expect(readFileSync(join(out.bound!, 'deep', 'kept.test.ts'), 'utf8')).toBe('more test code\n')
    expect(git(repo, 'rev-parse', 'main')).toBe(tip)
    expect(git(repo, 'ls-tree', '-r', '--name-only', 'main')).not.toContain('.werk-heldout')
    expect(git(repo, 'status', '--porcelain')).toBe('')
    expect(git(repo, 'worktree', 'list').split('\n')).toHaveLength(1)
  })

  test('test output under the test directory with a name git quotes is not a change to the product', async () => {
    const repo = runRepo()
    use([
      {
        match: 'You are the binder',
        files: { '.werk-heldout/test-results/69-72 a person ✓/trace.zip': 'zip\n' },
        result: '[{"id": "01.1", "result": "pass"}, {"id": "01.2", "result": "pass"}]',
      },
    ])
    const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: STEPS, sessionDir, label: 'after-01' })
    expect(out.verdicts.map((v) => v.result)).toEqual(['pass', 'pass'])
  })

  test('the report file wins over a last reply that a later turn turned into prose (#val-heldout-binder-report-file)', async () => {
    const repo = runRepo()
    const report = '[{"id": "01.1", "result": "pass"}, {"id": "01.2", "result": "fail", "detail": "no list"}]'
    use([
      {
        match: 'You are the binder',
        files: { '.werk-heldout/verdicts.json': report },
        result: 'Same typecheck error again. My earlier report is unchanged.',
      },
    ])
    const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: STEPS, sessionDir, label: 'after-01' })
    expect(out.verdicts.map((v) => v.result)).toEqual(['pass', 'fail'])
    expect(existsSync(join(keptDir(repo, 'r1'), 'verdicts.json'))).toBe(false)
  })

  test('a binder that changes a product file voids its whole report', async () => {
    const repo = runRepo()
    use([
      {
        match: 'You are the binder',
        files: { 'app.txt': 'fitted\n' },
        result: '[{"id": "01.1", "result": "pass"}, {"id": "01.2", "result": "pass"}]',
      },
    ])
    const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: STEPS, sessionDir, label: 'after-01' })
    expect(
      out.verdicts.every((v) => v.result === 'binder-error' && v.detail === 'the binder changed files outside .werk-heldout/: app.txt'),
    ).toBe(true)
  })

  test('a binder that wrote no test leaves no copy', async () => {
    const repo = runRepo()
    use([{ match: 'You are the binder', result: '[{"id": "01.1", "result": "pass"}, {"id": "01.2", "result": "pass"}]' }])
    const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: STEPS, sessionDir, label: 'after-01' })
    expect(out.bound).toBeUndefined()
    expect(existsSync(join(repo, '.werk', 'heldout', 'r1', 'bound'))).toBe(false)
  })

  test('a failed binder session marks every step a binder error, never a pass', async () => {
    const repo = runRepo()
    use([
      {
        match: 'You are the binder',
        files: { '.werk-heldout/half.test.ts': 'half\n' },
        // Its last words claim a pass; the session failed, so they count for nothing.
        result: '[{"id": "01.1", "result": "pass"}, {"id": "01.2", "result": "pass"}]',
        exitCode: 1,
        stderr: 'binder crashed',
      },
    ])
    const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: STEPS, sessionDir, label: 'after-01' })
    expect(out.error).toBe('binder crashed')
    expect(out.verdicts).toEqual([
      { id: '01.1', result: 'binder-error', detail: 'the binder session failed: binder crashed' },
      { id: '01.2', result: 'binder-error', detail: 'the binder session failed: binder crashed' },
    ])
    // What it wrote before it failed is still kept for a person.
    expect(readdirSync(out.bound!)).toEqual(['half.test.ts'])
    expect(git(repo, 'worktree', 'list').split('\n')).toHaveLength(1)
  })

  test('in a target repository the binder runs on its main line, and the bound copy stays with the map (#build-target)', async () => {
    const map = runRepo()
    // The map's own repository has no main line: a bind there would be a binder error.
    git(map, 'branch', '-m', 'main', 'trunk')
    const target = runRepo()
    use([
      {
        match: 'You are the binder',
        files: { '.werk-heldout/t.test.ts': 'test\n' },
        result: '[{"id": "01.1", "result": "pass"}, {"id": "01.2", "result": "pass"}]',
      },
    ])
    const out = await runHeldout(map, { ...LIMITS, run: 'r1', steps: STEPS, sessionDir, label: 'after-01', repo: target })
    expect(out.verdicts.map((v) => v.result)).toEqual(['pass', 'pass'])
    expect(out.bound).toBe(join(map, '.werk', 'heldout', 'r1', 'bound', 'after-01'))
    expect(git(target, 'worktree', 'list').split('\n')).toHaveLength(1)
  })

  test('a step is bound once: the next run binds only the steps with no bound test and runs the kept ones with no agent (#val-heldout-bind-new)', async () => {
    const repo = runRepo()
    const rule = (ids: Record<string, string>, files: Record<string, string>) => ({
      match: 'You are the binder',
      files: { ...files, '.werk-heldout/commands.json': JSON.stringify(ids) },
      result: JSON.stringify(Object.keys(ids).map((id) => ({ id, result: 'pass', detail: 'ok' }))),
    })
    const first = use([rule({ '01.1': 'sh .werk-heldout/one.sh' }, { '.werk-heldout/one.sh': 'exit 0\n' })])
    const a = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'after-01' })
    expect(a.verdicts.map((v) => v.result)).toEqual(['pass'])
    expect(first.calls()).toHaveLength(1)

    const second = use([rule({ '01.2': 'sh .werk-heldout/two.sh' }, { '.werk-heldout/two.sh': 'echo two broke; exit 1\n' })])
    const b = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: STEPS, sessionDir, label: 'after-02' })
    expect(b.verdicts.map((v) => [v.id, v.result])).toEqual([
      ['01.1', 'pass'],
      ['01.2', 'pass'],
    ])
    expect(second.calls()).toHaveLength(1)
    expect(second.calls()[0].prompt).not.toContain('### 01.1')

    // Both are bound now: a later merge runs both tests and calls no binder.
    const third = use([{ match: 'You are the binder', result: '[]' }])
    const c = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'after-03' })
    expect(c.verdicts.map((v) => [v.id, v.result])).toEqual([['01.1', 'pass']])
    expect(c.costUsd).toBe(0)
    expect(third.calls()).toHaveLength(0)
  })

  describe('a kept test that goes red is bound once more before the step counts red (#val-heldout-rebind-red)', () => {
    /** Step 01.1 bound once, its kept test now red; `rebind` answers the second binding. */
    async function redKept(repo: string, rebind: FakeRule) {
      use([
        {
          match: 'You are the binder',
          files: {
            '.werk-heldout/one.sh': 'exit 0\n',
            '.werk-heldout/lib.sh': ': helper\n',
            '.werk-heldout/commands.json': JSON.stringify({ '01.1': 'sh .werk-heldout/one.sh' }),
          },
          result: '[{"id": "01.1", "result": "pass", "detail": "ok"}]',
        },
      ])
      await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'after-01' })
      writeFileSync(join(repo, '.werk', 'heldout', 'r1', 'bound-kept', 'one.sh'), 'echo old address gone; exit 1\n')
      return use([rebind])
    }

    test('a new test that passes replaces the kept one, and the step counts green', async () => {
      const repo = runRepo()
      const fake = await redKept(repo, {
        match: 'You are the binder',
        // The old test is out of the tree; its helper stays.
        sh: [
          'test ! -e .werk-heldout/one.sh',
          'test -e .werk-heldout/lib.sh',
          `cp '${join(repo, '.werk', 'heldout', 'r1', 'evidence', 'after-02', 'index.json')}' '${join(repo, 'seen.json')}'`,
        ],
        files: { '.werk-heldout/two.sh': 'exit 0\n', '.werk-heldout/commands.json': JSON.stringify({ '01.1': 'sh .werk-heldout/two.sh' }) },
        result: '[{"id": "01.1", "result": "pass", "detail": "new test passed"}]',
      })
      const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'after-02' })
      expect(out.verdicts).toMatchObject([{ id: '01.1', result: 'pass' }])
      expect(fake.calls()).toHaveLength(1)
      expect(fake.calls()[0].prompt).toContain('### 01.1')
      // #val-heldout-evidence: the red does not count, and no test executes, while the step is bound again.
      expect(JSON.parse(readFileSync(join(repo, 'seen.json'), 'utf8')).steps[0].state).toBe('waiting')
      const kept = JSON.parse(readFileSync(join(repo, '.werk', 'heldout', 'r1', 'bound-kept', 'kept.json'), 'utf8'))
      expect(kept['01.1'].run).toBe('sh .werk-heldout/two.sh')
    })

    test('a new test that fails too makes the step red, with the output of both tests, and the kept store keeps the old test', async () => {
      const repo = runRepo()
      // The failed new test is written over the old test's path: the kept store must not take it.
      await redKept(repo, {
        match: 'You are the binder',
        files: {
          '.werk-heldout/one.sh': 'exit 3\n',
          '.werk-heldout/two.sh': 'exit 4\n',
          '.werk-heldout/commands.json': JSON.stringify({ '01.1': 'sh .werk-heldout/two.sh' }),
        },
        result: '[{"id": "01.1", "result": "fail", "detail": "the list is empty"}]',
      })
      const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'after-02' })
      expect(out.verdicts[0].result).toBe('fail')
      expect(out.verdicts[0].detail).toContain('old address gone')
      expect(out.verdicts[0].detail).toContain('the list is empty')
      const store = join(repo, '.werk', 'heldout', 'r1', 'bound-kept')
      expect(JSON.parse(readFileSync(join(store, 'kept.json'), 'utf8'))['01.1'].run).toBe('sh .werk-heldout/one.sh')
      expect(readFileSync(join(store, 'one.sh'), 'utf8')).toBe('echo old address gone; exit 1\n')
      // The rebind is used up: the next run runs the old test, calls no binder, and is red with its output.
      const fake = use([{ match: 'You are the binder', result: '[]' }])
      const again = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'after-03' })
      expect(again.verdicts[0].result).toBe('fail')
      expect(again.verdicts[0].detail).toContain('old address gone')
      expect(fake.calls()).toHaveLength(0)
    })

    test('each final run binds a red step again, though an earlier final run used its rebind (#val-heldout-rebind-per-final)', async () => {
      const repo = runRepo()
      await redKept(repo, { match: 'You are the binder', result: '[{"id": "01.1", "result": "fail", "detail": "the product breaks"}]' })
      const first = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'final-1' })
      expect(first.verdicts).toMatchObject([{ id: '01.1', result: 'fail' }])
      // A second final run: the kept test is still stale, and the fresh binding passes.
      const fake = use([
        {
          match: 'You are the binder',
          files: {
            '.werk-heldout/two.sh': 'exit 0\n',
            '.werk-heldout/commands.json': JSON.stringify({ '01.1': 'sh .werk-heldout/two.sh' }),
          },
          result: '[{"id": "01.1", "result": "pass", "detail": "new test passed"}]',
        },
      ])
      const second = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'final-2' })
      expect(second.verdicts).toMatchObject([{ id: '01.1', result: 'pass' }])
      expect(fake.calls()).toHaveLength(1)
    })

    test('a run with noRebind leaves a red kept test red, calls no binder and uses up no rebind', async () => {
      const repo = runRepo()
      await redKept(repo, { match: 'You are the binder', result: '[]' })
      const probe = use([{ match: 'You are the binder', result: '[]' }])
      const base = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'own-01-1-base', noRebind: true })
      expect(base.verdicts).toMatchObject([{ id: '01.1', result: 'fail' }])
      expect(base.verdicts[0].detail).not.toContain('A new binding')
      expect(probe.calls()).toHaveLength(0)
      expect(existsSync(join(repo, '.werk', 'heldout', 'r1', 'rebound.json'))).toBe(false)
      // The rebind of the build is still there.
      const fake = use([
        {
          match: 'You are the binder',
          files: {
            '.werk-heldout/two.sh': 'exit 0\n',
            '.werk-heldout/commands.json': JSON.stringify({ '01.1': 'sh .werk-heldout/two.sh' }),
          },
          result: '[{"id": "01.1", "result": "pass", "detail": "new"}]',
        },
      ])
      const built = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'after-02' })
      expect(built.verdicts).toMatchObject([{ id: '01.1', result: 'pass' }])
      expect(fake.calls()).toHaveLength(1)
    })

    test('a step is bound again at most once per run: its next red stays red with no binder', async () => {
      const repo = runRepo()
      await redKept(repo, {
        match: 'You are the binder',
        result: '[{"id": "01.1", "result": "binder-error", "detail": "could not start"}]',
      })
      const second = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'after-02' })
      // A second binding that could not run leaves the step not run, and keeps the old test.
      expect(second.verdicts).toMatchObject([{ id: '01.1', result: 'binder-error' }])
      const fake = use([{ match: 'You are the binder', result: '[]' }])
      const third = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'after-03' })
      expect(third.verdicts).toMatchObject([{ id: '01.1', result: 'fail' }])
      expect(third.verdicts[0].detail).toContain('old address gone')
      expect(fake.calls()).toHaveLength(0)
    })
  })

  describe("a red test in a ticket's own gate runs once more on the same candidate (#val-heldout-own-rerun)", () => {
    /** A kept test for step 01.1 that logs each run to `log`, and is red until `mark` exists. */
    function flakyKept(repo: string, script: (mark: string, log: string) => string) {
      const dir = mkdtempSync(join(tmpdir(), 'werk-heldout-flaky-'))
      const mark = join(dir, 'mark')
      const log = join(dir, 'runs.log')
      const kept = join(repo, '.werk', 'heldout', 'r1', 'bound-kept')
      mkdirSync(kept, { recursive: true })
      writeFileSync(join(kept, 'one.sh'), script(mark, log))
      writeFileSync(join(kept, 'kept.json'), JSON.stringify({ '01.1': { print: stepPrint(STEPS[0]), run: 'sh .werk-heldout/one.sh' } }))
      const runs = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).length : 0)
      return { runs }
    }
    /** Red on its first run, green on every run after it. */
    const redOnce = (mark: string, log: string) =>
      `echo run >> '${log}'\nif [ -e '${mark}' ]; then echo the card shows; exit 0; fi\ntouch '${mark}'\necho the card is missing after the restart; exit 1\n`

    test('green on the second run passes the step as flaky, with no binder, and the evidence keeps both runs', async () => {
      const repo = runRepo()
      const t = flakyKept(repo, redOnce)
      const fake = use([{ match: 'You are the binder', result: '[]' }])
      const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'own-01-1', rerunRed: true })
      expect(out.verdicts).toMatchObject([{ id: '01.1', result: 'pass', flaky: true }])
      expect(out.verdicts[0].detail).toContain('the card is missing after the restart')
      expect(t.runs()).toBe(2)
      expect(fake.calls()).toHaveLength(0)
      const output = readFileSync(join(repo, '.werk', 'heldout', 'r1', 'evidence', 'own-01-1', '01.1', 'output.txt'), 'utf8')
      expect(output).toContain('the card is missing after the restart')
      expect(output).toContain('the card shows')
    })

    test('red on the second run keeps the step red, and the rebind follows as before', async () => {
      const repo = runRepo()
      const t = flakyKept(repo, (_mark, log) => `echo run >> '${log}'\necho the card is missing; exit 1\n`)
      const fake = use([{ match: 'You are the binder', result: '[{"id": "01.1", "result": "fail", "detail": "the new test is red too"}]' }])
      const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'own-01-1', rerunRed: true })
      expect(out.verdicts).toMatchObject([{ id: '01.1', result: 'fail' }])
      expect(out.verdicts[0].flaky).toBeUndefined()
      expect(out.verdicts[0].detail).toContain('the card is missing')
      expect(t.runs()).toBe(2)
      expect(fake.calls()).toHaveLength(1)
    })

    test('a run without the rerun, such as the final run or the base probe, runs a red test once', async () => {
      const repo = runRepo()
      const t = flakyKept(repo, redOnce)
      use([{ match: 'You are the binder', result: '[]' }])
      const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'final-1', noRebind: true })
      expect(out.verdicts).toMatchObject([{ id: '01.1', result: 'fail' }])
      expect(t.runs()).toBe(1)
    })

    test('a step the binder just bound red runs its new kept test once more, and green passes it as flaky', async () => {
      const repo = runRepo()
      const dir = mkdtempSync(join(tmpdir(), 'werk-heldout-flaky-'))
      use([
        {
          match: 'You are the binder',
          files: {
            '.werk-heldout/one.sh': `echo run >> '${join(dir, 'runs.log')}'; echo the card shows\n`,
            '.werk-heldout/commands.json': JSON.stringify({ '01.1': 'sh .werk-heldout/one.sh' }),
          },
          result: '[{"id": "01.1", "result": "fail", "detail": "the card is missing after the restart"}]',
        },
      ])
      const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'own-01-1', rerunRed: true })
      expect(out.verdicts).toMatchObject([{ id: '01.1', result: 'pass', flaky: true }])
      expect(out.verdicts[0].detail).toContain('the card is missing after the restart')
      expect(readFileSync(join(dir, 'runs.log'), 'utf8').trim().split('\n')).toHaveLength(1)
    })
  })

  test('each kept test leaves its output and the files it wrote in the run evidence, green and red alike (#val-heldout-evidence)', async () => {
    const repo = runRepo()
    const kept = join(repo, '.werk', 'heldout', 'r1', 'bound-kept')
    mkdirSync(kept, { recursive: true })
    // The green test leaves a screenshot where the run asks; the red one writes a browser report.
    writeFileSync(join(kept, 'a.sh'), 'echo seen one; printf png > "$WERK_SHOTS/home.png"\n')
    writeFileSync(
      join(kept, 'b.sh'),
      'mkdir -p test-results/b; echo trace > test-results/b/trace.txt; echo the send button stays on; exit 1\n',
    )
    writeFileSync(
      join(kept, 'kept.json'),
      JSON.stringify({
        '01.1': { print: stepPrint(STEPS[0]), run: 'sh .werk-heldout/a.sh' },
        '01.2': { print: stepPrint(STEPS[1]), run: 'sh .werk-heldout/b.sh' },
      }),
    )
    use([{ match: 'You are the binder', result: '[]' }])
    await runHeldout(repo, { ...LIMITS, run: 'r1', steps: STEPS, sessionDir, label: 'final-1', noRebind: true })
    const root = join(repo, '.werk', 'heldout', 'r1', 'evidence', 'final-1')
    const index = JSON.parse(readFileSync(join(root, 'index.json'), 'utf8'))
    expect(index.endedAt).toBeDefined()
    expect(
      index.steps.map((s: { id: string; title: string; state: string; files: string[] }) => [s.id, s.title, s.state, s.files]),
    ).toEqual([
      ['01.1', 'one', 'pass', ['output.txt', 'home.png']],
      ['01.2', 'two', 'fail', ['output.txt', 'test-results/b/trace.txt']],
    ])
    expect(readFileSync(join(root, '01.1', 'output.txt'), 'utf8')).toContain('seen one')
    expect(readFileSync(join(root, '01.2', 'output.txt'), 'utf8')).toContain('the send button stays on')
  })

  test('a kept setup script builds one base project per run, and each kept test works in its own copy of it (#val-heldout-binder-base)', async () => {
    const repo = runRepo()
    const kept = join(repo, '.werk', 'heldout', 'r1', 'bound-kept')
    mkdirSync(kept, { recursive: true })
    writeFileSync(join(kept, 'setup.sh'), 'echo built >> "$WERK_BASE/log"; echo one > "$WERK_BASE/card"\n')
    // Each test edits its copy of the base. The second still sees one card, not the first's edit.
    writeFileSync(
      join(kept, 'a.sh'),
      'test -n "$WERK_BASE" || exit 1; d=$(mktemp -d); cp -R "$WERK_BASE/." "$d"; echo changed > "$d/card"; test "$(cat "$d/log" | wc -l)" -eq 1\n',
    )
    writeFileSync(
      join(kept, 'b.sh'),
      'test -n "$WERK_BASE" || exit 1; d=$(mktemp -d); cp -R "$WERK_BASE/." "$d"; test "$(cat "$d/card")" = one\n',
    )
    writeFileSync(
      join(kept, 'kept.json'),
      JSON.stringify({
        '01.1': { print: stepPrint(STEPS[0]), run: 'sh .werk-heldout/a.sh' },
        // A run command of several simple commands: the base reaches the last one too.
        '01.2': { print: stepPrint(STEPS[1]), run: 'cd .werk-heldout && sh b.sh' },
      }),
    )
    const fake = use([{ match: 'You are the binder', result: '[]' }])
    const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: STEPS, sessionDir, label: 'after-03' })
    expect(out.verdicts.map((v) => [v.id, v.result])).toEqual([
      ['01.1', 'pass'],
      ['01.2', 'pass'],
    ])
    expect(fake.calls()).toHaveLength(0)
  })

  test('every shell command of the binder has the base path, and the base goes with the run (#val-heldout-base-env)', async () => {
    const repo = runRepo()
    use([
      {
        match: 'You are the binder',
        // Two separate shell lines, as two tool calls: the second has no export from the first.
        sh: [
          'echo one > "$WERK_BASE/card"',
          'test -n "$WERK_BASE" && mkdir .werk-heldout && cp -R "$WERK_BASE/." .werk-heldout/copy && echo "$WERK_BASE" > .werk-heldout/base-path',
        ],
        result: '[{"id": "01.1", "result": "pass"}]',
      },
    ])
    const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'after-01' })
    expect(readdirSync(join(out.bound!, 'copy'))).toEqual(['card'])
    const base = readFileSync(join(out.bound!, 'base-path'), 'utf8').trim()
    expect(base).toStartWith(join(tmpdir(), 'werk-heldout-base-'))
    expect(existsSync(base)).toBe(false)
  })

  test('a setup script that fails makes every kept test not run, never a pass; dropping it forgets the tests too (#val-heldout-binder-base)', async () => {
    const repo = runRepo()
    const kept = join(repo, '.werk', 'heldout', 'r1', 'bound-kept')
    mkdirSync(kept, { recursive: true })
    writeFileSync(join(kept, 'setup.sh'), 'echo no data; exit 1\n')
    writeFileSync(join(kept, 'a.sh'), 'exit 0\n')
    writeFileSync(join(kept, 'kept.json'), JSON.stringify({ '01.1': { print: stepPrint(STEPS[0]), run: 'sh .werk-heldout/a.sh' } }))
    use([{ match: 'You are the binder', result: '[]' }])
    const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'after-03' })
    expect(out.verdicts).toMatchObject([{ id: '01.1', result: 'binder-error' }])
    expect(out.verdicts[0].detail).toContain('no data')
    dropSetup(repo, 'r1')
    expect(existsSync(join(kept, 'setup.sh'))).toBe(false)
    expect(JSON.parse(readFileSync(join(kept, 'kept.json'), 'utf8'))).toEqual({})
  })

  describe('a kept test never starts with an empty or missing base (#val-heldout-base-env)', () => {
    test('a base path that is empty, the root folder, or no folder is refused; no base is refused only to a test that reads it', () => {
      expect(baseRefusal('', true)).toContain('empty')
      expect(baseRefusal('  ', false)).toContain('empty')
      expect(baseRefusal('/', true)).toContain('empty')
      expect(baseRefusal(join(tmpdir(), 'werk-no-such-base'), false)).toContain('does not exist')
      expect(baseRefusal(undefined, true)).toContain('no setup script')
      expect(baseRefusal(undefined, false)).toBeUndefined()
      expect(baseRefusal(tmpdir(), true)).toBeUndefined()
    })

    /** Kept tests for step 01.1 whose files are `files`; `ran` is where a test that starts marks it. */
    function keptStore(files: (ran: string) => Record<string, string>) {
      const repo = runRepo()
      const ran = join(repo, 'ran')
      const kept = join(repo, '.werk', 'heldout', 'r1', 'bound-kept')
      mkdirSync(kept, { recursive: true })
      for (const [name, text] of Object.entries(files(ran))) writeFileSync(join(kept, name), text)
      writeFileSync(join(kept, 'kept.json'), JSON.stringify({ '01.1': { print: stepPrint(STEPS[0]), run: 'sh .werk-heldout/a.sh' } }))
      use([{ match: 'You are the binder', result: '[]' }])
      return { repo, ran }
    }

    test('a kept test that reads the base, with no setup script to build it, is not run', async () => {
      // The copy sits in a helper the test sources: the run still sees that the tests read the base.
      const { repo, ran } = keptStore((ran) => ({
        'a.sh': `touch '${ran}'; . .werk-heldout/lib.sh\n`,
        'lib.sh': 'ls "$WERK_BASE"\n',
      }))
      const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'final-1', noRebind: true })
      expect(out.verdicts).toMatchObject([{ id: '01.1', result: 'binder-error' }])
      expect(out.verdicts[0].detail).toContain('no setup script')
      expect(existsSync(ran)).toBe(false)
    })

    test('a setup script that removes the base leaves every kept test not run', async () => {
      const { repo, ran } = keptStore((ran) => ({ 'setup.sh': 'rmdir "$WERK_BASE"\n', 'a.sh': `touch '${ran}'\n` }))
      const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'final-1', noRebind: true })
      expect(out.verdicts).toMatchObject([{ id: '01.1', result: 'binder-error' }])
      expect(out.verdicts[0].detail).toContain('does not exist')
      expect(existsSync(ran)).toBe(false)
    })

    test('a kept test that writes past the limit into its temp folder is stopped and not run, and the folder goes', async () => {
      const { repo } = keptStore(() => ({
        'a.sh':
          'd=$(mktemp -d); echo "$d" > "$WERK_SHOTS/tmp-path"; dd if=/dev/zero of="$d/big" bs=1024 count=4096 2>/dev/null; sleep 30\n',
      }))
      const since = Date.now()
      const out = await runHeldout(repo, {
        ...LIMITS,
        run: 'r1',
        steps: [STEPS[0]],
        sessionDir,
        label: 'final-1',
        noRebind: true,
        tmpLimit: { limitBytes: 1024 * 1024, pollMs: 100 },
      })
      expect(Date.now() - since).toBeLessThan(15_000)
      expect(out.verdicts).toMatchObject([{ id: '01.1', result: 'binder-error' }])
      expect(out.verdicts[0].detail).toContain('temp folder')
      const tmp = readFileSync(join(repo, '.werk', 'heldout', 'r1', 'evidence', 'final-1', '01.1', 'tmp-path'), 'utf8').trim()
      expect(tmp).not.toStartWith(join(tmpdir(), 'tmp.'))
      expect(existsSync(tmp)).toBe(false)
    })
  })

  test('a kept bound test that runs slowly still has its worktree when the binder ran in the same call', async () => {
    const repo = runRepo()
    const bind = (id: string, script: string) => ({
      match: 'You are the binder',
      files: { [`.werk-heldout/${id}.sh`]: script, '.werk-heldout/commands.json': JSON.stringify({ [id]: `sh .werk-heldout/${id}.sh` }) },
      result: JSON.stringify([{ id, result: 'pass', detail: 'ok' }]),
    })
    use([bind('01.1', 'exit 0\n')])
    await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'after-01' })
    writeFileSync(join(repo, '.werk', 'heldout', 'r1', 'bound-kept', '01.1.sh'), 'sleep 1\ntest -f app.txt\n')
    use([bind('01.2', 'exit 0\n')])
    const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: STEPS, sessionDir, label: 'after-02' })
    expect(out.verdicts.map((v) => [v.id, v.result])).toEqual([
      ['01.1', 'pass'],
      ['01.2', 'pass'],
    ])
  })

  test('a step whose text changed has its old bound test dropped and is bound again', async () => {
    const repo = runRepo()
    const bind = (id: string) => ({
      match: 'You are the binder',
      files: { '.werk-heldout/x.sh': 'exit 0\n', '.werk-heldout/commands.json': JSON.stringify({ [id]: 'sh .werk-heldout/x.sh' }) },
      result: JSON.stringify([{ id, result: 'pass', detail: 'ok' }]),
    })
    use([bind('01.1')])
    await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'after-01' })
    const fake = use([bind('01.1')])
    await runHeldout(repo, {
      ...LIMITS,
      run: 'r1',
      steps: [{ ...STEPS[0], text: 'Scenario: reworded\nGiven a\nWhen b\nThen c' }],
      sessionDir,
      label: 'after-02',
    })
    expect(fake.calls()).toHaveLength(1)
  })

  test('a binder that records no command for a step leaves it unbound, so the next run binds it again', async () => {
    const repo = runRepo()
    use([{ match: 'You are the binder', files: { '.werk-heldout/x.sh': 'exit 0\n' }, result: '[{"id": "01.1", "result": "pass"}]' }])
    await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'after-01' })
    const fake = use([{ match: 'You are the binder', result: '[{"id": "01.1", "result": "pass"}]' }])
    await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'after-02' })
    expect(fake.calls()).toHaveLength(1)
  })

  test('the time limit is the configured limit plus five minutes for each step (#val-heldout-notrun-time-limit)', () => {
    expect(BINDER_MS_PER_STEP).toBe(300_000)
    // Ticket T has 4 held-out steps: 10 + 4 x 5 = 30 minutes.
    expect(binderTimeoutMs(600_000, 4)).toBe(30 * 60_000)
    expect(binderTimeoutMs(600_000, 8)).toBe(50 * 60_000)
    expect(binderTimeoutMs(20_000, 0)).toBe(20_000)
  })

  test('with no main line every step is a binder error, and no binder runs', async () => {
    const repo = runRepo()
    git(repo, 'branch', '-m', 'main', 'trunk')
    const fake = use([{ match: 'You are the binder', result: '[]' }])
    const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: STEPS, sessionDir, label: 'after-01' })
    expect(out.verdicts.map((v) => [v.result, v.detail])).toEqual([
      ['binder-error', 'no main line branch main'],
      ['binder-error', 'no main line branch main'],
    ])
    expect(fake.calls()).toHaveLength(0)
  })
})

describe('the final run starts one test writer per group of tickets (#val-heldout-final-writers)', () => {
  /** One step for each of four tickets. */
  const FOUR: Step[] = ['01', '02', '03', '04'].map((n) => ({
    id: `${n}.1`,
    ticket: `r1/${n}`,
    text: `Scenario: step ${n}\nGiven a\nWhen b\nThen c`,
  }))
  const WRITERS = { perGroup: 1, atOnce: 2 }
  /** A test writer for one step: it writes its own test and command, and reports `result`. */
  const writer = (id: string, more: Partial<FakeRule> = {}): FakeRule => ({
    match: `### ${id.replace('.', '\\.')}`,
    files: { [`.werk-heldout/${id}.sh`]: 'exit 0\n', '.werk-heldout/commands.json': JSON.stringify({ [id]: `sh .werk-heldout/${id}.sh` }) },
    result: JSON.stringify([{ id, result: 'pass', detail: 'ok' }]),
    ...more,
  })
  const keptSetup = (repo: string, text = 'echo base > "$WERK_BASE/card"\n') => {
    mkdirSync(keptDir(repo, 'r1'), { recursive: true })
    writeFileSync(join(keptDir(repo, 'r1'), 'setup.sh'), text)
  }

  test("each group gets its own session, worktree and copy for a person, and every group's test is kept for the next run", async () => {
    const repo = runRepo()
    keptSetup(repo)
    const fake = use(FOUR.map((s) => writer(s.id)))
    const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: FOUR, sessionDir, label: 'final-1', writers: WRITERS })
    expect(out.verdicts.map((v) => [v.id, v.result])).toEqual(FOUR.map((s) => [s.id, 'pass']))
    const calls = fake.calls()
    expect(calls).toHaveLength(4)
    // Each session is told only its own group's steps, and works in a tree of its own.
    for (const s of FOUR) expect(calls.filter((c) => c.prompt.includes(`### ${s.id}`))).toHaveLength(1)
    expect(new Set(calls.map((c) => c.cwd)).size).toBe(4)
    expect(readdirSync(join(heldoutDir(repo, 'r1'), 'bound')).sort()).toEqual(['final-1-g1', 'final-1-g2', 'final-1-g3', 'final-1-g4'])
    expect(
      readdirSync(sessionDir)
        .filter((f) => f.startsWith('binder-'))
        .sort(),
    ).toEqual(['final-1-g1', 'final-1-g2', 'final-1-g3', 'final-1-g4'].map((l) => `binder-${l}.jsonl`))
    // Every group's test and command is in the one kept store, and the setup script is unchanged.
    const kept = JSON.parse(readFileSync(join(keptDir(repo, 'r1'), 'kept.json'), 'utf8'))
    expect(Object.keys(kept).sort()).toEqual(FOUR.map((s) => s.id))
    expect(readFileSync(join(keptDir(repo, 'r1'), 'setup.sh'), 'utf8')).toBe('echo base > "$WERK_BASE/card"\n')
    expect(git(repo, 'worktree', 'list').split('\n')).toHaveLength(1)
    // The next run runs the kept tests with no test writer.
    const next = use([{ match: 'You are the binder', result: '[]' }])
    const again = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: FOUR, sessionDir, label: 'final-2', writers: WRITERS })
    expect(again.verdicts.map((v) => v.result)).toEqual(['pass', 'pass', 'pass', 'pass'])
    expect(next.calls()).toHaveLength(0)
  })

  test("a writer's step waits and has its result when its session ends: only a test that executes is running", async () => {
    const repo = runRepo()
    keptSetup(repo)
    const seen = join(mkdtempSync(join(tmpdir(), 'werk-writers-')), 'seen.json')
    const index = join(repo, '.werk', 'heldout', 'r1', 'evidence', 'final-1', 'index.json')
    use([writer('01.1'), writer('02.1', { sh: [`cp '${index}' '${seen}'`] })])
    await runHeldout(repo, {
      ...LIMITS,
      run: 'r1',
      steps: FOUR.slice(0, 2),
      sessionDir,
      label: 'final-1',
      writers: { perGroup: 1, atOnce: 1 },
    })
    // #val-heldout-evidence: what the board read while the second writer worked.
    expect(JSON.parse(readFileSync(seen, 'utf8')).steps.map((s: { state: string }) => s.state)).toEqual(['pass', 'waiting'])
  })

  test('no more sessions than the limit run at once, and the next group starts when one ends', async () => {
    const repo = runRepo()
    keptSetup(repo)
    const log = join(mkdtempSync(join(tmpdir(), 'werk-writers-')), 'log')
    use(FOUR.map((s) => writer(s.id, { sh: [`echo start >> ${log}; sleep 1; echo end >> ${log}`] })))
    await runHeldout(repo, { ...LIMITS, run: 'r1', steps: FOUR, sessionDir, label: 'final-1', writers: WRITERS })
    let now = 0
    let most = 0
    for (const line of readFileSync(log, 'utf8').trim().split('\n')) {
      now += line === 'start' ? 1 : -1
      most = Math.max(most, now)
    }
    expect(most).toBe(2)
  })

  test('a failed group leaves its steps not run, and the other groups go on', async () => {
    const repo = runRepo()
    keptSetup(repo)
    use([writer('01.1'), writer('02.1', { exitCode: 1, stderr: 'writer crashed' }), writer('03.1'), writer('04.1')])
    const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: FOUR, sessionDir, label: 'final-1', writers: WRITERS })
    expect(out.verdicts.map((v) => [v.id, v.result])).toEqual([
      ['01.1', 'pass'],
      ['02.1', 'binder-error'],
      ['03.1', 'pass'],
      ['04.1', 'pass'],
    ])
    expect(out.verdicts[1].detail).toBe('the binder session failed: writer crashed')
    expect(Object.keys(JSON.parse(readFileSync(join(keptDir(repo, 'r1'), 'kept.json'), 'utf8'))).sort()).toEqual(['01.1', '03.1', '04.1'])
  })

  test('with no kept setup script the first group writes it alone; a later group that writes another one keeps no test', async () => {
    const repo = runRepo()
    const log = join(mkdtempSync(join(tmpdir(), 'werk-writers-')), 'log')
    const three = FOUR.slice(0, 3)
    const withSetup = (id: string, text: string) => ({ ...writer(id).files, '.werk-heldout/setup.sh': text })
    const fake = use([
      writer('01.1', { files: withSetup('01.1', 'one setup\n'), sh: [`echo start 1 >> ${log}; sleep 1; echo end 1 >> ${log}`] }),
      writer('02.1', { files: withSetup('02.1', 'another setup\n'), sh: [`echo start 2 >> ${log}`] }),
      writer('03.1', { sh: [`echo start 3 >> ${log}`] }),
    ])
    const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: three, sessionDir, label: 'final-1', writers: WRITERS })
    expect(fake.calls()).toHaveLength(3)
    // The first group ended before any other started.
    expect(readFileSync(log, 'utf8').trim().split('\n').slice(0, 2)).toEqual(['start 1', 'end 1'])
    // Its verdict stands; its test is not kept, and the first group's setup script stays.
    expect(out.verdicts.map((v) => v.result)).toEqual(['pass', 'pass', 'pass'])
    expect(Object.keys(JSON.parse(readFileSync(join(keptDir(repo, 'r1'), 'kept.json'), 'utf8'))).sort()).toEqual(['01.1', '03.1'])
    expect(readFileSync(join(keptDir(repo, 'r1'), 'setup.sh'), 'utf8')).toBe('one setup\n')
    expect(existsSync(join(keptDir(repo, 'r1'), '02.1.sh'))).toBe(false)
  })

  test('without writer groups, or with one group, one session writes every test as before', async () => {
    const repo = runRepo()
    keptSetup(repo)
    const fake = use([
      {
        match: 'You are the binder',
        result: JSON.stringify(FOUR.map((s) => ({ id: s.id, result: 'pass', detail: 'ok' }))),
      },
    ])
    await runHeldout(repo, { ...LIMITS, run: 'r1', steps: FOUR, sessionDir, label: 'final-1', writers: { perGroup: 5, atOnce: 3 } })
    expect(fake.calls()).toHaveLength(1)
    expect(readdirSync(join(heldoutDir(repo, 'r1'), 'bound'))).toEqual(['final-1'])
  })
})

describe('the target repository dependencies', () => {
  const PKG = JSON.stringify({ name: 'target', dependencies: { dep: 'file:./dep' } })
  const DEP = JSON.stringify({ name: 'dep', version: '1.0.0' })

  test('the worktree installs its own dependencies from the lockfile, and the checkout stays as it was', async () => {
    const repo = makeRepo({ 'package.json': PKG, 'dep/package.json': DEP })
    Bun.spawnSync(['bun', 'install'], { cwd: repo })
    rmSync(join(repo, 'node_modules'), { recursive: true, force: true })
    git(repo, 'add', 'bun.lock')
    git(repo, 'commit', '-q', '-m', 'lock')
    const fake = use([{ match: 'You are the binder', result: '[{"id": "01.1", "result": "pass"}, {"id": "01.2", "result": "pass"}]' }])
    const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: STEPS, sessionDir, label: 'after-01' })
    expect(out.verdicts.map((v) => v.result)).toEqual(['pass', 'pass'])
    expect(fake.calls()).toHaveLength(1)
    expect(existsSync(join(repo, 'node_modules'))).toBe(false)
  })

  test('a failed install marks every step a binder error, never a pass', async () => {
    const repo = makeRepo({ 'package.json': PKG })
    const fake = use([{ match: 'You are the binder', result: '[{"id": "01.1", "result": "pass"}, {"id": "01.2", "result": "pass"}]' }])
    const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: STEPS, sessionDir, label: 'after-01' })
    expect(out.verdicts.map((v) => v.result)).toEqual(['binder-error', 'binder-error'])
    expect(out.verdicts[0].detail).toStartWith("installing the target's dependencies failed")
    expect(fake.calls()).toHaveLength(0)
  })
})

describe('a test that is written again (#val-heldout-judge-wrong-test)', () => {
  /** A writer that reports a pass, whatever its test does. */
  const writer = (commands?: object): FakeRule => ({
    match: 'You are the binder',
    files: {
      '.werk-heldout/one.sh': 'exit 1\n',
      ...(commands ? { '.werk-heldout/commands.json': JSON.stringify(commands) } : {}),
    },
    result: JSON.stringify([{ id: '01.1', result: 'pass', detail: 'it works' }]),
  })
  const run = (repo: string) =>
    runHeldout(repo, {
      ...LIMITS,
      run: 'r1',
      steps: [STEPS[0]!],
      label: 'final-1-repair',
      sessionDir,
      repair: { '01.1': 'the test read an old label' },
    })

  test("the writer gets the judge's reason, and the one run of its test is the verdict", async () => {
    const repo = runRepo()
    const fake = use([writer({ '01.1': 'sh .werk-heldout/one.sh' })])
    const out = await run(repo)
    expect(fake.calls()[0]!.prompt).toContain('> the test read an old label')
    expect(out.verdicts).toMatchObject([{ id: '01.1', result: 'fail' }])
    expect(fake.calls()).toHaveLength(1)
  })

  test('with no kept test nothing ran, so the step is not run', async () => {
    const repo = runRepo()
    use([writer()])
    const out = await run(repo)
    expect(out.verdicts).toMatchObject([{ id: '01.1', result: 'binder-error' }])
  })
})

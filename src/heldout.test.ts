import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { authorSteps, BINDER_MS_PER_STEP, binderTimeoutMs, dropSetup, runHeldout, stepsFile } from './heldout.ts'
import type { Step } from './heldout.ts'
import { keptDir, stepPrint } from './heldout-text.ts'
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

describe('the step author (#lp-heldout-author)', () => {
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

describe('the binder (#lp-heldout-binder)', () => {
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

  test('in a target repository the binder runs on its main line, and the bound copy stays with the map (#st-build-target)', async () => {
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
        sh: ['test ! -e .werk-heldout/one.sh', 'test -e .werk-heldout/lib.sh'],
        files: { '.werk-heldout/two.sh': 'exit 0\n', '.werk-heldout/commands.json': JSON.stringify({ '01.1': 'sh .werk-heldout/two.sh' }) },
        result: '[{"id": "01.1", "result": "pass", "detail": "new test passed"}]',
      })
      const out = await runHeldout(repo, { ...LIMITS, run: 'r1', steps: [STEPS[0]], sessionDir, label: 'after-02' })
      expect(out.verdicts).toMatchObject([{ id: '01.1', result: 'pass' }])
      expect(fake.calls()).toHaveLength(1)
      expect(fake.calls()[0].prompt).toContain('### 01.1')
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
      'd=$(mktemp -d); cp -R "$WERK_BASE/." "$d"; echo changed > "$d/card"; test "$(cat "$d/log" | wc -l)" -eq 1\n',
    )
    writeFileSync(join(kept, 'b.sh'), 'd=$(mktemp -d); cp -R "$WERK_BASE/." "$d"; test "$(cat "$d/card")" = one\n')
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
          'mkdir .werk-heldout && cp -R "$WERK_BASE/." .werk-heldout/copy && echo "$WERK_BASE" > .werk-heldout/base-path',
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

  test('the time limit grows with the steps: the configured limit or a per-step allowance, the larger (#st-heldout-notrun)', () => {
    expect(BINDER_MS_PER_STEP).toBe(120_000)
    expect(binderTimeoutMs(600_000, 2)).toBe(600_000)
    expect(binderTimeoutMs(600_000, 10)).toBe(10 * BINDER_MS_PER_STEP)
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

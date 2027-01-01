// `werk heldout repair` (#val-heldout-judge-wrong-test), run through the real command line.
import { expect, test } from 'bun:test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { appendBoard, readBoard } from './board.ts'
import { recordJudged } from './heldout.ts'
import { cli } from './test/harness.ts'
import { fakeClaude, git, makeRepo, writeLog } from './testing/fixture.ts'

const TEXT = 'Scenario: the list\nGiven a project\nWhen the person opens it\nThen it shows'

/** A run that ended with one step red, which the judge found to have a wrong test. */
function ended(verdict: 'test' | 'product' = 'test') {
  const repo = makeRepo({ 'app.txt': 'the app\n' })
  const tip = git(repo, 'rev-parse', 'main')
  writeLog(repo, [])
  const boardPath = join(repo, '.werk', 'board.jsonl')
  mkdirSync(join(repo, '.werk', 'heldout', 'r'), { recursive: true })
  writeFileSync(join(repo, '.werk', 'heldout', 'r', '01.steps.md'), `${TEXT}\n`)
  const step = { id: '01.1', ticket: 'r/01', text: TEXT }
  recordJudged(repo, 'r', step, { id: '01.1', action: verdict, verdict, why: 'the test reads an old label' })
  const add = (type: Parameters<typeof appendBoard>[0], payload: object) => appendBoard(type, payload as never, { path: boardPath })
  add('project.target', { repo })
  add('ticket.planned', { id: 'r/01', run: 'r', file: 'x', title: 'T', blockedBy: [] })
  add('ticket.merge', { id: 'r/01', green: true, commit: tip })
  add('ticket.moved', { id: 'r/01', to: 'done' })
  add('ticket.heldout', { id: 'r/01', green: false, failed: ['01.1 the list'], commit: tip, passed: ['09.9'] })
  const fake = fakeClaude([
    {
      match: 'You are the binder',
      files: { '.werk-heldout/list.sh': 'exit 0\n', '.werk-heldout/commands.json': '{"01.1": "sh .werk-heldout/list.sh"}' },
      result: '[{"id": "01.1", "result": "pass", "detail": "it shows"}]',
    },
  ])
  const run = (...args: string[]) =>
    cli(['heldout', ...args], {
      cwd: repo,
      log: join(repo, '.werk', 'log.jsonl'),
      env: {
        PATH: `${fake.bin}:${process.env.PATH}`,
        FAKE_CLAUDE_SCRIPT: fake.script,
        WERK_BOARD: boardPath,
        WERK_PIPELINE: join(repo, '.werk', 'pipeline.jsonl'),
      },
    })
  return { repo, boardPath, fake, run }
}

test('writes the test again, records the green step and writes the digest, and does it only once', () => {
  const p = ended()
  const out = p.run('repair', 'r', '01.1')
  expect(out.stderr).toContain('test written again: 01.1 the list: pass')
  expect(out.stdout).toContain('step 01.1: green')
  const events = readBoard(p.boardPath)
  expect(events.findLast((e) => e.type === 'ticket.heldout')!.payload).toMatchObject({ id: 'r/01', green: true, passed: ['09.9', '01.1'] })
  const digest = readFileSync(join(p.repo, '.werk', 'runs', 'r-digest.md'), 'utf8')
  expect(digest).toContain('- r/01 step 01.1 the list — green')
  expect(digest).toContain('Every step ran green on the last merge.')
  expect(events.some((e) => e.type === 'run.digest')).toBe(true)
  const again = p.run('repair', 'r', '01.1')
  expect(again.code).not.toBe(0)
  expect(p.fake.calls()).toHaveLength(1)
})

test('refuses a step whose test the judge did not find wrong, and starts no session', () => {
  const p = ended('product')
  const out = p.run('repair', 'r', '01.1')
  expect(out.code).not.toBe(0)
  expect(out.stderr).toContain('the judge did not find the test of step 01.1 wrong')
  expect(p.fake.calls()).toHaveLength(0)
})

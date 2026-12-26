/**
 * The e2e server: `bun src/cli.ts serve --port 4941` on a throwaway copy of the fixture .werk.
 * The port is the first of the tree's range when WERK_PORT_FIRST is set (#build-tree-ports).
 *
 * The fixture is copied, not served in place, because the server writes next to the log
 * (serve.lock, attachments/). A fake `claude` goes first on PATH, the same one `bun test`
 * uses, so nothing a spec does can reach a real agent — see #how-test-browser.
 */
import { appendFileSync, chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { testPort } from '../src/test/test-ports.ts'

const PORT = process.env.WERK_E2E_PORT ?? String(testPort(0))
const root = join(import.meta.dir, '..')
const dir = mkdtempSync(join(tmpdir(), 'werk-e2e-'))
cpSync(join(import.meta.dir, 'fixtures', 'werk'), join(dir, '.werk'), { recursive: true })

// #ui-measure-tests: three recorded unit test runs, dated now so they fall in the default window.
const run = (minutesAgo: number, failed: object[]) =>
  JSON.stringify({ at: new Date(Date.now() - minutesAgo * 60_000).toISOString(), tests: 100, failed })
const slow = {
  name: 'a classifier that times out counts as not looping',
  file: 'src/overseer.test.ts',
  ms: 303,
  timeout: true,
  message: 'test timed out after 300ms',
}
writeFileSync(
  join(dir, '.werk', 'test-runs.jsonl'),
  [
    run(120, []),
    run(60, [slow]),
    run(10, [slow, { name: 'a plain assertion', file: 'src/a.test.ts', ms: 2, timeout: false, message: 'Expected: 2' }]),
  ].join('\n') + '\n',
)

// #ms-visual-cost: two judged tickets and one with no screen change, dated now. The judge of
// v/01 costs 0.30 of 1.30 dollars and blocked once; the judge of v/02 costs 0.10 of 2.10.
let seq = 0
const step = (minutesAgo: number, type: string, payload: object) =>
  JSON.stringify({ seq: ++seq, at: new Date(Date.now() - minutesAgo * 60_000).toISOString(), actor: 'agent', type, payload })
const judgedPass = (ticket: string, minutesAgo: number, builder: number, judge: number | null, visual: object[] | null) => {
  const ref = { build: `b-${ticket}`, ticket, pass: 1 }
  return [
    step(minutesAgo, 'step.started', { ...ref, step: 'pass' }),
    step(minutesAgo, 'step.ended', { ...ref, step: 'session', name: 'pass-1', ms: 600_000, costUsd: builder, result: 'ok' }),
    ...(judge == null
      ? []
      : [step(minutesAgo, 'step.ended', { ...ref, step: 'session', name: 'visual-1', ms: 120_000, costUsd: judge, result: 'ok' })]),
    step(minutesAgo, 'step.ended', {
      ...ref,
      step: 'pass',
      ms: 900_000,
      result: 'green',
      pass_end: { green: true, checks: [], ...(visual ? { visual } : {}) },
    }),
  ]
}
writeFileSync(
  join(dir, '.werk', 'pipeline.jsonl'),
  [
    ...judgedPass('v/01', 90, 1.0, 0.3, [{ area: 'visual', severity: 'HIGH', file: 'home.png', impact: 'the title overlaps the button' }]),
    ...judgedPass('v/02', 50, 2.0, 0.1, []),
    ...judgedPass('v/03', 20, 1.0, null, null),
  ].join('\n') + '\n',
)

// #build-run-digest: the demo run's digest, which the plan drawer shows in parts.
appendFileSync(
  join(dir, '.werk', 'board.jsonl'),
  `${JSON.stringify({
    seq: 27,
    at: '2026-10-03T10:00:00.000Z',
    actor: 'agent',
    type: 'run.digest',
    payload: {
      run: 'demo',
      text: '# Run demo\n\n1 merged, 0 parked. Cost $5.31.\n\n## Proposed cards, reviewed\n\n- #demo-card — A proposed rule.\n\n## Decisions the agents made\n\n- demo/01 d1: a builder choice\n\n## Merged\n\n- demo/01 Show the five columns — 3 passes, $1.00\n\n## Held-out evidence\n\n- red: 01.2 Send is disabled\n\n## Measures\n\n- passes: 3, red 2',
      merged: 1,
      parked: 0,
      decisions: 1,
      questions: 0,
    },
  })}\n`,
)

// #ui-board-plan-heldout: the demo plan's final held-out run, still working. Step 01.2 is red
// with a screenshot, 01.1 passed, 02.1 is running.
const heldout = join(dir, '.werk', 'heldout', 'demo', 'evidence', 'final-1')
const stepOf = (id: string, title: string, state: string, files: string[], ms?: number) => ({
  id,
  ticket: `demo/${id.slice(0, 2)}`,
  title,
  text: `Scenario: ${title}\nGiven the board\nThen it works`,
  state,
  files,
  ...(ms === undefined ? {} : { ms }),
})
mkdirSync(join(heldout, '01.1'), { recursive: true })
mkdirSync(join(heldout, '01.2'), { recursive: true })
writeFileSync(join(heldout, '01.1', 'output.txt'), '1 pass\n')
writeFileSync(join(heldout, '01.2', 'output.txt'), 'expect(locator).toBeDisabled() failed\nReceived: enabled\n')
// A 1×1 PNG.
writeFileSync(
  join(heldout, '01.2', 'send.png'),
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
)
writeFileSync(
  join(heldout, 'index.json'),
  JSON.stringify({
    label: 'final-1',
    startedAt: new Date().toISOString(),
    steps: [
      stepOf('01.1', 'The board lists every ticket', 'pass', ['output.txt'], 1200),
      stepOf('01.2', 'Send is disabled while the server is down', 'fail', ['output.txt', 'send.png'], 41000),
      stepOf('02.1', 'A ticket opens at its address', 'running', []),
    ],
  }),
)

const bin = join(dir, 'bin')
mkdirSync(bin)
writeFileSync(join(bin, 'claude'), `#!/bin/sh\nexec bun ${JSON.stringify(join(root, 'src', 'test', 'fake-claude.ts'))} "$@"\n`)
chmodSync(join(bin, 'claude'), 0o755)

// #proj-add: a project needs a git repository. The list is the fixture's own.
Bun.spawnSync(['git', 'init', '-q'], { cwd: dir })
const server = Bun.spawn(['bun', join(root, 'src', 'cli.ts'), 'serve', '--port', PORT], {
  cwd: dir,
  env: {
    ...process.env,
    WERK_LOG: join(dir, '.werk', 'log.jsonl'),
    WERK_CONFIG_DIR: join(dir, 'config'),
    WERK_DEV: '',
    WERK_NO_TITLES: '1',
    WERK_NO_CONNECTION_WATCH: '1',
    PATH: `${bin}:${process.env.PATH}`,
  },
  stdout: 'inherit',
  stderr: 'inherit',
})

const stop = () => {
  server.kill('SIGTERM')
}
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
const code = await server.exited
rmSync(dir, { recursive: true, force: true })
process.exit(code ?? 0)

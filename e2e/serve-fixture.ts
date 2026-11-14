/**
 * The e2e server: `bun src/cli.ts serve --port 4941` on a throwaway copy of the fixture .werk.
 * The port is the first of the tree's range when WERK_PORT_FIRST is set (#build-tree-ports).
 *
 * The fixture is copied, not served in place, because the server writes next to the log
 * (serve.lock, attachments/). A fake `claude` goes first on PATH, the same one `bun test`
 * uses, so nothing a spec does can reach a real agent — see #werk-test-visual.
 */
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { testPort } from '../src/test/test-ports.ts'

const PORT = process.env.WERK_E2E_PORT ?? String(testPort(0))
const root = join(import.meta.dir, '..')
const dir = mkdtempSync(join(tmpdir(), 'werk-e2e-'))
cpSync(join(import.meta.dir, 'fixtures', 'werk'), join(dir, '.werk'), { recursive: true })

// #vi-flow-ms-tests: three recorded unit test runs, dated now so they fall in the default window.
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

const bin = join(dir, 'bin')
mkdirSync(bin)
writeFileSync(join(bin, 'claude'), `#!/bin/sh\nexec bun ${JSON.stringify(join(root, 'src', 'test', 'fake-claude.ts'))} "$@"\n`)
chmodSync(join(bin, 'claude'), 0o755)

// #werk-projects-add: a project needs a git repository. The list is the fixture's own.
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

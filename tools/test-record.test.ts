import { afterEach, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RUNS_FILE, recordRun } from './test-record.ts'

const dirs: string[] = []
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'werk-record-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A real report: the runner's own JUnit file for one test that passes, one that fails and one that reaches its time limit. */
function realReport(): string {
  const dir = temp()
  writeFileSync(
    join(dir, 'a.test.ts'),
    `import { test, expect } from 'bun:test'
test('ok', () => {})
test('bad', () => { expect(1).toBe(2) })
test('slow', async () => { await Bun.sleep(300) }, 30)
`,
  )
  const report = join(dir, 'junit.xml')
  Bun.spawnSync([process.execPath, 'test', '--reporter=junit', `--reporter-outfile=${report}`, 'a.test.ts'], {
    cwd: dir,
    stdout: 'ignore',
    stderr: 'ignore',
  })
  return report
}

test('a unit test run on a checkout leaves a record with its timeouts counted apart', () => {
  const folder = temp()
  mkdirSync(join(folder, '.git'))
  expect(recordRun(folder, realReport(), new Date('2026-12-17T10:00:00Z'))).toBe(true)
  const record = JSON.parse(readFileSync(join(folder, RUNS_FILE), 'utf8').trim())
  expect(record).toMatchObject({ endedAt: '2026-12-17T10:00:00.000Z', ran: 3, timeouts: 1 })
  expect(record.failed.map((test: { name: string; timeout: boolean }) => [test.name, test.timeout])).toEqual([
    ['bad', false],
    ['slow', true],
  ])
})

test('each run adds one line, and a worktree leaves none', () => {
  const folder = temp()
  mkdirSync(join(folder, '.git'))
  const report = realReport()
  recordRun(folder, report, new Date(0))
  recordRun(folder, report, new Date(1))
  expect(readFileSync(join(folder, RUNS_FILE), 'utf8').trim().split('\n')).toHaveLength(2)

  const worktree = temp()
  writeFileSync(join(worktree, '.git'), 'gitdir: /elsewhere')
  expect(recordRun(worktree, report, new Date(0))).toBe(false)
  expect(existsSync(join(worktree, RUNS_FILE))).toBe(false)
})

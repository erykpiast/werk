import { describe, expect, test } from 'bun:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fullRun } from './main-run.ts'
import { git, makeRepo } from './testing/fixture.ts'

describe('the full run and the time limit (#build-check-time-hard)', () => {
  test('a check killed at its limit runs once more before it counts, and each result is returned', async () => {
    const repo = makeRepo()
    // The first run hangs, the second is quick: a kill that load made, not the suite.
    writeFileSync(join(repo, 'Makefile'), 'test:\n\t@test -f ran || { touch ran; sleep 20; }\nlint:\n\t@true\n')
    git(repo, 'add', 'Makefile')
    git(repo, 'commit', '-q', '-m', 'the checks')
    const dir = mkdtempSync(join(tmpdir(), 'werk-full-'))
    const results = await fullRun(repo, git(repo, 'rev-parse', 'HEAD'), ['make lint', 'make test'], { dir, timeoutMs: 1500 })
    expect(results.map((c) => [c.cmd, c.ok])).toEqual([
      ['make lint', true],
      ['make test', true],
    ])
    // A kill at a limit names no flaky test.
    expect(results.map((c) => c.flaky)).toEqual([undefined, undefined])
  })
})

describe('the full run and a flaky test (#build-flaky-ticket)', () => {
  test('a check green on its rerun gives the tests of the first run that were red', async () => {
    const repo = makeRepo()
    writeFileSync(join(repo, 'Makefile'), 'test:\n\t@test -f ran || { touch ran; echo "(fail) sum > adds [1ms]"; exit 1; }\n')
    git(repo, 'add', 'Makefile')
    git(repo, 'commit', '-q', '-m', 'the checks')
    const dir = mkdtempSync(join(tmpdir(), 'werk-full-'))
    const results = await fullRun(repo, git(repo, 'rev-parse', 'HEAD'), ['make test'], { dir })
    expect(results.map((c) => [c.cmd, c.ok, c.flaky])).toEqual([['make test', true, ['sum > adds']]])
  })
})

import { expect, test } from 'bun:test'
import { GIT_PAUSES_MS } from '@werk/build'
import { type GitDeps, runGit } from './git-run.ts'

const LOCK = "fatal: Unable to create '/r/.git/index.lock': File exists."
const bytes = (text: string) => new TextEncoder().encode(text)

function fake(results: ({ code: number; text?: string; err?: string } | Error)[]): GitDeps & { calls: number; pauses: number[] } {
  const deps = {
    calls: 0,
    pauses: [] as number[],
    spawn() {
      const next = results[Math.min(deps.calls++, results.length - 1)] as { code: number; text?: string; err?: string } | Error
      if (next instanceof Error) throw next
      return { code: next.code, bytes: bytes(next.text ?? ''), err: next.err ?? '' }
    },
    sleep: (ms: number) => void deps.pauses.push(ms),
  }
  return deps
}

test('a lock error and then success returns the success', () => {
  const deps = fake([
    { code: 128, err: LOCK },
    { code: 128, err: LOCK },
    { code: 0, text: 'done' },
  ])
  const result = runGit('/r', ['status'], deps, {})
  expect(result).toMatchObject({ code: 0, transient: false })
  expect(new TextDecoder().decode(result.bytes)).toBe('done')
  expect(deps.pauses).toEqual([1000, 2000])
})

test('a call that fails under load on every try is tried five times over about 12 seconds, then reported as transient', () => {
  const deps = fake([{ code: 128, err: LOCK }])
  const result = runGit('/r', ['status'], deps, {})
  expect(deps.calls).toBe(5)
  expect(deps.pauses).toEqual([...GIT_PAUSES_MS])
  expect(result).toMatchObject({ code: 128, transient: true })
})

test('a git that could not start for lack of processes is tried again', () => {
  const deps = fake([Object.assign(new Error('spawn EAGAIN'), { code: 'EAGAIN' }), { code: 0 }])
  expect(runGit('/r', ['status'], deps, {}).code).toBe(0)
  expect(deps.calls).toBe(2)
})

test('a failure that names the repository is not tried again, and another start error is thrown', () => {
  const deps = fake([{ code: 128, err: 'fatal: not a git repository' }])
  expect(runGit('/r', ['status'], deps, {})).toMatchObject({ code: 128, transient: false })
  expect(deps.calls).toBe(1)
  expect(() => runGit('/r', ['status'], fake([Object.assign(new Error('no git'), { code: 'ENOENT' })]), {})).toThrow('no git')
})

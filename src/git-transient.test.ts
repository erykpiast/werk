import { describe, expect, test } from 'bun:test'
import { mainLineTip, GitFailure } from './merge.ts'
import { isTransientGit } from './git-transient.ts'
import { makeRepo } from './testing/fixture.ts'

describe('a git failure that says nothing about the repository (#build-git-transient)', () => {
  test('a git that did not start, or met a lock or a fork limit, is transient', () => {
    expect(isTransientGit({ code: -1, stderr: 'spawn git EAGAIN' })).toBe(true)
    expect(isTransientGit({ code: 128, stderr: 'fatal: Unable to create \'/r/.git/index.lock\': File exists.' })).toBe(true)
    expect(isTransientGit({ code: 128, stderr: 'fatal: failed to read .git/worktrees/x/commondir: Undefined error: 0' })).toBe(true)
    expect(isTransientGit({ code: 128, stderr: 'fork: Resource temporarily unavailable' })).toBe(true)
  })

  test('a plain git answer is not transient', () => {
    expect(isTransientGit({ code: 0, stderr: '' })).toBe(false)
    expect(isTransientGit({ code: 1, stderr: '' })).toBe(false)
    expect(isTransientGit({ code: 128, stderr: "fatal: a branch named 'x' already exists" })).toBe(false)
  })

  test('a missing main line is a plain error; a git that cannot run is a GitFailure', async () => {
    const repo = makeRepo()
    await expect(mainLineTip(repo, 'nope')).rejects.toThrow('no main line branch nope')
    const e = await mainLineTip('/nonexistent-werk-dir', 'main').catch((x) => x)
    expect(e).toBeInstanceOf(GitFailure)
  })
})

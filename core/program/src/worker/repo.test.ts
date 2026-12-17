import { afterEach, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GitFailure, gitMust, isAncestor, mainLine, NoMainLine, tipOf, worktreeFrom } from './repo.ts'

const dirs: string[] = []
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'werk-repo-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function repo(branch = 'main'): string {
  const dir = temp()
  gitMust(dir, ['init', '-q', '-b', branch])
  writeFileSync(join(dir, 'a'), 'a')
  gitMust(dir, ['add', '-A'])
  gitMust(dir, ['commit', '-q', '-m', 'first'])
  return dir
}

test('the main line is the branch called main or master', () => {
  expect(mainLine(repo('main'))).toBe('main')
  expect(mainLine(repo('master'))).toBe('master')
})

test('a repository with no main line is a missing main line', () => {
  expect(() => mainLine(repo('trunk'))).toThrow(NoMainLine)
})

test('a main-line read that fails is a git failure, never a missing branch', () => {
  const notARepo = temp()
  expect(() => mainLine(notARepo)).toThrow(GitFailure)
  expect(() => mainLine(join(notARepo, 'gone'))).toThrow()
})

test('a call that must succeed names the failed call, and a failed ancestor read is a git failure', () => {
  const dir = repo()
  expect(() => gitMust(dir, ['rev-parse', '--verify', 'nope^{commit}'])).toThrow('failed')
  expect(isAncestor(dir, tipOf(dir, 'main'), 'main')).toBe(true)
  expect(() => isAncestor(dir, 'nope', 'main')).toThrow(GitFailure)
})

test('a worktree starts a branch at a commit', () => {
  const dir = repo()
  const tree = join(temp(), 'wt')
  mkdirSync(tree)
  rmSync(tree, { recursive: true })
  worktreeFrom(dir, tree, 'b', tipOf(dir, 'main'))
  expect(tipOf(tree, 'HEAD')).toBe(tipOf(dir, 'main'))
})

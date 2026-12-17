import { expect, test } from 'bun:test'
import { GIT_PAUSES_MS, GIT_TRIES, isTransientSpawn, isTransientText } from './git-transient.ts'

test('a git call is tried again four times over about 12 seconds', () => {
  expect(GIT_TRIES).toBe(5)
  const total = GIT_PAUSES_MS.reduce((sum, pause) => sum + pause, 0)
  expect(total).toBeGreaterThanOrEqual(11000)
  expect(total).toBeLessThanOrEqual(13000)
})

test('a lock and a lack of processes, files or memory are transient', () => {
  for (const text of [
    "fatal: Unable to create '/r/.git/index.lock': File exists.",
    'Another git process seems to be running in this repository',
    "error: cannot lock ref 'refs/heads/x'",
    'fatal: cannot fork() for rev-list: Resource temporarily unavailable',
    'error: Too many open files',
    'fatal: Out of memory, malloc failed',
    'fatal: unable to create thread: Resource temporarily unavailable',
  ])
    expect(isTransientText(text)).toBe(true)
})

test('an error that names the repository is not transient', () => {
  expect(isTransientText('fatal: not a git repository (or any of the parent directories): .git')).toBe(false)
  expect(isTransientText('fatal: invalid reference: nope')).toBe(false)
  expect(isTransientText('')).toBe(false)
})

test('an error of starting git is transient for a lack of processes, files or memory only', () => {
  expect(isTransientSpawn({ code: 'EAGAIN' })).toBe(true)
  expect(isTransientSpawn({ code: 'EMFILE' })).toBe(true)
  expect(isTransientSpawn({ code: 'ENOENT' })).toBe(false)
  expect(isTransientSpawn(null)).toBe(false)
})

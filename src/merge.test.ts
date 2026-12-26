import { describe, expect, test } from 'bun:test'
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { runCheck } from './loop.ts'
import { MAIN_LINE, mergeTicket } from './merge.ts'
import { git, makeRepo } from './testing/fixture.ts'

/** Commit `files` on `branch`, cut from `from`, and go back to main. */
function commitOn(repo: string, branch: string, from: string, files: Record<string, string>) {
  git(repo, 'checkout', '-q', '-b', branch, from)
  commitHere(repo, files, `on ${branch}`)
  git(repo, 'checkout', '-q', 'main')
}

/** Commit `files` on the branch checked out in `repo`. */
function commitHere(repo: string, files: Record<string, string>, message = 'a commit') {
  for (const [path, content] of Object.entries(files)) writeFileSync(join(repo, path), content)
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', message)
}

const worktrees = (repo: string) => git(repo, 'worktree', 'list').split('\n')

describe('the merge queue step (#build-merge)', () => {
  test('the main line is the branch main', () => {
    expect(MAIN_LINE).toBe('main')
  })

  test('a merge conflict is a red merge, and the main line stays where it was', async () => {
    const repo = makeRepo({ 'a.txt': 'base\n' })
    commitOn(repo, 'werk-build/B1', 'main', { 'a.txt': 'from the ticket\n' })
    commitHere(repo, { 'a.txt': 'from the main line\n' })
    const before = git(repo, 'rev-parse', 'main')
    const m = await mergeTicket(repo, { branch: 'werk-build/B1', ticket: 'r1/01', checks: ['true'] })
    expect(m.green).toBe(false)
    if (m.green || 'checkoutBlocked' in m) throw new Error('expected a red merge')
    expect(m.cmd).toBe('git merge werk-build/B1')
    expect(m.code).not.toBe(0)
    expect(m.tail).toContain('CONFLICT')
    // #build-conflict: the result says it was a conflict, not a red check.
    expect(m.conflict).toBe(true)
    // No check ran on a tree that did not merge.
    expect(m.checks).toEqual([])
    expect(git(repo, 'rev-parse', 'main')).toBe(before)
    expect(worktrees(repo)).toHaveLength(1)
  })

  test('two sides that only added lines conflict too, and the ticket goes back (#build-conflict-agent)', async () => {
    const repo = makeRepo({ 'list.txt': 'a\n' })
    commitOn(repo, 'werk-build/B1', 'main', { 'list.txt': 'a\nticket\n' })
    commitHere(repo, { 'list.txt': 'a\nmain\n' })
    const m = await mergeTicket(repo, { branch: 'werk-build/B1', ticket: 'r1/01', checks: ['true'] })
    expect(m).toMatchObject({ green: false, conflict: true })
    expect(git(repo, 'show', 'main:list.txt')).toBe('a\nmain')
  })

  for (const checkedOut of [true, false]) {
    test(`a main line that moved during the checks is never overwritten (${checkedOut ? 'checked out' : 'not checked out'})`, async () => {
      const repo = makeRepo()
      commitOn(repo, 'werk-build/B1', 'main', { 'ticket.txt': 'ticket\n' })
      commitOn(repo, 'elsewhere', 'main', { 'other.txt': 'another merge\n' })
      if (!checkedOut) git(repo, 'checkout', '-q', '--detach')
      const moved = git(repo, 'rev-parse', 'elsewhere')
      // The check itself moves the main line, the way a second merge would mid-check.
      const m = await mergeTicket(repo, { branch: 'werk-build/B1', ticket: 'r1/01', checks: [`git update-ref refs/heads/main ${moved}`] })
      expect(m.green).toBe(false)
      if (m.green || 'checkoutBlocked' in m) throw new Error('expected a red merge')
      expect(m.cmd).toBe(checkedOut ? 'git rev-parse main' : 'git update-ref')
      expect(m.checks.map((c) => c.ok)).toEqual([true])
      expect(git(repo, 'rev-parse', 'main')).toBe(moved)
      expect(git(repo, 'ls-tree', '--name-only', 'main')).not.toContain('ticket.txt')
      expect(worktrees(repo)).toHaveLength(1)
    })
  }

  test('a red check on the tree the pass checked merges, where a conflict does not (#build-merge-red)', async () => {
    const repo = makeRepo()
    commitOn(repo, 'werk-build/B1', 'main', { 'ticket.txt': 'ticket\n' })
    const m = await mergeTicket(repo, { branch: 'werk-build/B1', ticket: 'r1/01', checks: ['false'] })
    if (!m.green || 'checkoutBlocked' in m) throw new Error('expected a green merge')
    expect(m.failed?.map((c) => c.cmd)).toEqual(['false'])
  })

  test('green with main not checked out moves the branch only', async () => {
    const repo = makeRepo()
    commitOn(repo, 'werk-build/B1', 'main', { 'ticket.txt': 'ticket\n' })
    git(repo, 'checkout', '-q', '--detach')
    const m = await mergeTicket(repo, { branch: 'werk-build/B1', ticket: 'r1/01', checks: ['true'] })
    expect(m).toMatchObject({ green: true })
    if (!m.green) return
    expect(git(repo, 'rev-parse', 'main')).toBe(m.commit)
    expect(git(repo, 'show', 'main:ticket.txt')).toBe('ticket')
  })

  test('green with main checked out in a clean worktree fast-forwards that worktree, files and all', async () => {
    const repo = makeRepo({ 'a.txt': 'base\n' })
    commitOn(repo, 'werk-build/B1', 'main', { 'a.txt': 'from the ticket\n', 'ticket.txt': 'ticket\n' })
    // The main line moved on after the ticket was cut, so the merge is a real merge commit.
    commitHere(repo, { 'main.txt': 'main\n' })
    const m = await mergeTicket(repo, { branch: 'werk-build/B1', ticket: 'r1/01', title: 'The list shows its count', checks: ['true'] })
    expect(m).toMatchObject({ green: true })
    if (!m.green) return
    expect(git(repo, 'rev-parse', 'main')).toBe(m.commit)
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(m.commit)
    // #build-commits-loop: git's merge form, with the ticket, its title and its trailer.
    expect(git(repo, 'log', '-1', '--format=%s', 'main')).toBe('Merge ticket r1/01: The list shows its count')
    expect(git(repo, 'log', '-1', '--format=%(trailers:key=Werk-Ticket,valueonly)', 'main')).toBe('r1/01')
    expect(readFileSync(join(repo, 'a.txt'), 'utf8')).toBe('from the ticket\n')
    expect(readFileSync(join(repo, 'ticket.txt'), 'utf8')).toBe('ticket\n')
    expect(git(repo, 'status', '--porcelain')).toBe('')
    expect(worktrees(repo)).toHaveLength(1)
  })

  test('a local change in the checkout that blocks the fast-forward moves nothing, and says which checkout', async () => {
    const repo = makeRepo({ 'a.txt': 'base\n' })
    commitOn(repo, 'werk-build/B1', 'main', { 'a.txt': 'from the ticket\n' })
    const before = git(repo, 'rev-parse', 'main')
    writeFileSync(join(repo, 'a.txt'), 'a person is editing this\n')
    const m = await mergeTicket(repo, { branch: 'werk-build/B1', ticket: 'r1/01', checks: ['true'] })
    expect(m.green).toBe(false)
    if (!('checkoutBlocked' in m)) throw new Error('expected a blocked checkout')
    expect(realpathSync(m.checkout)).toBe(realpathSync(repo))
    expect(m.detail).toContain('a.txt')
    expect(m.checks.map((c) => c.ok)).toEqual([true])
    expect(git(repo, 'rev-parse', 'main')).toBe(before)
    expect(readFileSync(join(repo, 'a.txt'), 'utf8')).toBe('a person is editing this\n')
    expect(worktrees(repo)).toHaveLength(1)
  })
})

describe('a red check on a tree that no pass checked refuses the merge (#build-merge-red)', () => {
  /** A ticket branch and a main line that moved on without touching the ticket's files. */
  const moved = () => {
    const repo = makeRepo()
    commitOn(repo, 'werk-build/B1', 'main', { 'ticket.txt': 'ticket\n' })
    commitHere(repo, { 'main.txt': 'main\n' })
    return repo
  }

  for (const checkedOut of [true, false]) {
    test(`the main line and the branch stay, and every red check is named (${checkedOut ? 'checked out' : 'not checked out'})`, async () => {
      const repo = moved()
      if (!checkedOut) git(repo, 'checkout', '-q', '--detach')
      const before = git(repo, 'rev-parse', 'main')
      const branch = git(repo, 'rev-parse', 'werk-build/B1')
      let gated = false
      const m = await mergeTicket(repo, {
        branch: 'werk-build/B1',
        ticket: 'r1/01',
        checks: ['true', 'echo first; exit 3', 'echo second; exit 1'],
        gate: async () => {
          gated = true
          return undefined
        },
      })
      if (m.green || 'checkoutBlocked' in m) throw new Error('expected a red merge')
      expect(m).toMatchObject({ cmd: 'echo first; exit 3', code: 3 })
      expect(m.conflict).toBeUndefined()
      expect(m.tail).toContain('$ echo second; exit 1 (exit 1)')
      expect(m.checks.map((c) => c.ok)).toEqual([true, false, false])
      // A stage after the checks does not run on a refused tree.
      expect(gated).toBe(false)
      expect(git(repo, 'rev-parse', 'main')).toBe(before)
      expect(git(repo, 'rev-parse', 'werk-build/B1')).toBe(branch)
      expect(worktrees(repo)).toHaveLength(1)
    })
  }

  test('a check that could not judge the new tree refuses it too', async () => {
    const repo = moved()
    const m = await mergeTicket(repo, {
      branch: 'werk-build/B1',
      ticket: 'r1/01',
      checks: ['no-such-tool-werk'],
      check: async (_tree, cmd) => ({ cmd, ok: false, code: 127, ms: 1, tail: 'not found', infra: 'command not found' }),
    })
    expect(m).toMatchObject({ green: false, code: 127, tail: 'not found' })
  })

  test('green checks merge a new tree', async () => {
    const repo = moved()
    const m = await mergeTicket(repo, { branch: 'werk-build/B1', ticket: 'r1/01', checks: ['true'] })
    expect(m.green).toBe(true)
  })

  test('a branch that holds the main line’s tip is the checked tree, also with a merge commit', async () => {
    const repo = moved()
    // The pass's tip-in: the branch takes the tip, so the queue's tree is the branch's tree.
    git(repo, 'checkout', '-q', 'werk-build/B1')
    git(repo, 'merge', '-q', '--no-edit', 'main')
    git(repo, 'checkout', '-q', 'main')
    const m = await mergeTicket(repo, { branch: 'werk-build/B1', ticket: 'r1/01', checks: ['false'] })
    if (!m.green || 'checkoutBlocked' in m) throw new Error('expected a green merge')
    expect(m.failed?.map((c) => c.cmd)).toEqual(['false'])
  })
})

describe('a red check on the checked tree does not stop the merge (#build-merge-red)', () => {
  test('a red check is run once, the merge goes through, and the red check is named', async () => {
    const repo = makeRepo()
    commitOn(repo, 'werk-build/B1', 'main', { 'ticket.txt': 'ticket\n' })
    const seen: string[] = []
    const m = await mergeTicket(repo, {
      branch: 'werk-build/B1',
      ticket: 'r1/01',
      checks: ['true', 'false', 'true'],
      check: async (tree, cmd) => {
        seen.push(cmd)
        return runCheck(tree, cmd, 10_000)
      },
    })
    expect(m.green).toBe(true)
    if (!m.green || 'checkoutBlocked' in m) throw new Error('expected a green merge')
    expect(m.failed?.map((c) => c.cmd)).toEqual(['false'])
    expect(seen).toEqual(['true', 'false', 'true'])
    expect(git(repo, 'rev-parse', 'main')).toBe(m.commit)
  })

  test('a check that could not run the code does not stop the merge either', async () => {
    const repo = makeRepo()
    commitOn(repo, 'werk-build/B1', 'main', { 'ticket.txt': 'ticket\n' })
    const m = await mergeTicket(repo, {
      branch: 'werk-build/B1',
      ticket: 'r1/01',
      checks: ['no-such-tool-werk'],
      check: async (_tree, cmd) => ({ cmd, ok: false, code: 127, ms: 1, tail: 'not found', infra: 'command not found' }),
    })
    expect(m.green).toBe(true)
    if (!m.green || 'checkoutBlocked' in m) throw new Error('expected a green merge')
    expect(m.failed).toHaveLength(1)
  })

  test('no red check leaves no failed list', async () => {
    const repo = makeRepo()
    commitOn(repo, 'werk-build/B1', 'main', { 'ticket.txt': 'ticket\n' })
    const m = await mergeTicket(repo, { branch: 'werk-build/B1', ticket: 'r1/01', checks: ['true'] })
    expect(m.green && !('checkoutBlocked' in m) && m.failed).toBeUndefined()
  })
})

describe('the change set of a merge (#pipe-affected-tests)', () => {
  const seen = (file: string) => `echo "[$WERK_CHANGED_SINCE]" > ${file}`

  test("the checks get the main line's tip as the change base, and none when every test must run", async () => {
    for (const allTests of [false, true]) {
      const repo = makeRepo()
      commitOn(repo, 'werk-build/B1', 'main', { 'ticket.txt': 'ticket\n' })
      const before = git(repo, 'rev-parse', 'main')
      const out = join(realpathSync(repo), '.git', 'seen')
      const m = await mergeTicket(repo, { branch: 'werk-build/B1', ticket: 'r1/01', checks: [seen(out)], allTests })
      expect(m.green).toBe(true)
      expect(readFileSync(out, 'utf8').trim()).toBe(allTests ? '[]' : `[${before}]`)
    }
  })
})

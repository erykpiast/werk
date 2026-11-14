import { describe, expect, test } from 'bun:test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { commitIfAddOnly, onlyAdds, unionOfAdds } from './union-merge.ts'
import { git, makeRepo } from './testing/fixture.ts'

describe('a conflict where both sides only added lines merges in code (#build-conflict-add-only)', () => {
  test('onlyAdds: every base line is still there, in order', () => {
    expect(onlyAdds('a\nb\n', 'a\nx\nb\ny\n')).toBe(true)
    expect(onlyAdds('', 'x\n')).toBe(true)
    expect(onlyAdds('a\nb\n', 'b\na\n')).toBe(false)
    expect(onlyAdds('a\nb\n', 'a\n')).toBe(false)
    expect(onlyAdds('a\n', 'A\n')).toBe(false)
  })

  function clash(ours: string, theirs: string, base = 'a\n') {
    const repo = makeRepo({ 'list.txt': base })
    git(repo, 'checkout', '-q', '-b', 'other')
    writeFileSync(join(repo, 'list.txt'), theirs)
    git(repo, 'commit', '-q', '-am', 'other')
    git(repo, 'checkout', '-q', 'main')
    writeFileSync(join(repo, 'list.txt'), ours)
    git(repo, 'commit', '-q', '-am', 'ours')
    try {
      git(repo, 'merge', '--no-edit', 'other')
    } catch {
      // The clash leaves the merge open.
    }
    return repo
  }

  test('two appended lines keep both, and the merge commits', async () => {
    const repo = clash('a\nours\n', 'a\ntheirs\n')
    expect(await commitIfAddOnly(repo)).toBe(true)
    expect(readFileSync(join(repo, 'list.txt'), 'utf8')).toBe('a\nours\ntheirs\n')
    expect(git(repo, 'rev-list', '--parents', '-n', '1', 'HEAD').split(' ')).toHaveLength(3)
  })

  test('two tests appended to one file keep the closing line of each', async () => {
    const base = 'test("a", () => {\n  a()\n})\n'
    const ours = `${base}test("x", () => {\n  x()\n})\n`
    const theirs = `${base}test("y", () => {\n  y()\n})\n`
    expect(unionOfAdds(base, ours, theirs)).toBe(`${base}test("x", () => {\n  x()\n})\ntest("y", () => {\n  y()\n})\n`)
    const repo = clash(ours, theirs, base)
    expect(await commitIfAddOnly(repo)).toBe(true)
    expect(readFileSync(join(repo, 'list.txt'), 'utf8').match(/^\}\)$/gm)).toHaveLength(3)
  })

  test('unionOfAdds: lines added in the middle stay in place, and the same lines on both sides stay once', () => {
    expect(unionOfAdds('a\nb\n', 'a\nx\nb\n', 'a\ny\nb\n')).toBe('a\nx\ny\nb\n')
    expect(unionOfAdds('a\nb\n', 'a\nx\nb\n', 'a\nb\ny\n')).toBe('a\nx\nb\ny\n')
    expect(unionOfAdds('a\n', 'a\nsame\n', 'a\nsame\n')).toBe('a\nsame\n')
    expect(unionOfAdds('', 'x\n', 'y\n')).toBe('x\ny\n')
  })

  test('a side that changed a base line is a real conflict, and the merge stays open', async () => {
    const repo = clash('a\nours\n', 'A\n')
    expect(await commitIfAddOnly(repo)).toBe(false)
    expect(git(repo, 'diff', '--name-only', '--diff-filter=U')).toBe('list.txt')
  })
})

import { afterEach, expect, test } from 'bun:test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { targetRefusal } from './target-check.ts'
import { tmpProject } from './testkit.ts'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const c of cleanups.splice(0)) c()
})

/** A project folder `proj` with a map folder, and a sibling folder for repositories. */
function setup() {
  const p = tmpProject('proj')
  cleanups.push(p.dispose)
  mkdirSync(join(p.dir, '.werk'))
  const repos = join(p.dir, '..', 'repos')
  mkdirSync(repos)
  return { root: p.dir, repos }
}

const git = (cwd: string, ...args: string[]) => {
  const r = Bun.spawnSync(['git', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' })
  if (r.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr.toString()}`)
}
const repo = (parent: string, name: string, branch: string, commit = true) => {
  const dir = join(parent, name)
  mkdirSync(dir)
  git(dir, 'init', '-q', '-b', branch)
  if (commit) {
    writeFileSync(join(dir, 'a'), 'a')
    git(dir, 'add', 'a')
    git(dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'a')
  }
  return dir
}

test('a repository with a main line is accepted, also one named master', () => {
  const { root, repos } = setup()
  expect(targetRefusal(root, repo(repos, 'a', 'main'))).toBeUndefined()
  expect(targetRefusal(root, repo(repos, 'b', 'master'))).toBeUndefined()
})

test('an empty repository whose HEAD names main is accepted, and one whose HEAD names another branch is refused', () => {
  const { root, repos } = setup()
  expect(targetRefusal(root, repo(repos, 'empty-main', 'main', false))).toBeUndefined()
  expect(targetRefusal(root, repo(repos, 'empty-dev', 'dev', false))).toContain('no main line')
})

test('a repository with commits and no main or master branch is refused', () => {
  const { root, repos } = setup()
  expect(targetRefusal(root, repo(repos, 'trunk', 'trunk'))).toContain('no main line')
})

test('a subfolder of a repository is refused and names the top folder', () => {
  const { root, repos } = setup()
  const top = repo(repos, 'a', 'main')
  mkdirSync(join(top, 'sub'))
  expect(targetRefusal(root, join(top, 'sub'))).toContain('inside the git repository')
})

test('a folder outside any repository, a file, and a missing path are refused', () => {
  const { root, repos } = setup()
  mkdirSync(join(repos, 'plain'))
  writeFileSync(join(repos, 'file'), 'x')
  expect(targetRefusal(root, join(repos, 'plain'))).toContain('not in a git repository')
  expect(targetRefusal(root, join(repos, 'file'))).toContain('not a folder')
  expect(targetRefusal(root, join(repos, 'missing'))).toContain('not a folder')
})

test("a repository that holds werk's store, or lies inside it, is refused", () => {
  const { root } = setup()
  git(root, 'init', '-q', '-b', 'main')
  expect(targetRefusal(root, root)).toContain("overlaps werk's store")
  expect(targetRefusal(root, join(root, '.werk'))).toContain("overlaps werk's store")
})

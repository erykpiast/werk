import { afterEach, expect, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createFileStore } from '@werk/store-file'
import { mapPaths } from './mapfolder.ts'
import { serve, tmpProject, werk } from './testkit.ts'

const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

const at = '2026-01-01T00:00:00Z'
const planned = (id: string, title: string, blockedBy: string[] = []) => ({ type: 'board:planned', at, actor: 'plan', id, title, blockedBy })

/** A served project whose board log holds the given events. */
async function board(events: Record<string, unknown>[] = []) {
  const p = tmpProject('proj')
  cleanups.push(p.dispose)
  const server = await serve(p.dir)
  cleanups.push(server.stop)
  const log = mapPaths(p.dir).board
  if (events.length > 0) await createFileStore(log).append(events as never)
  const lines = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).length : 0)
  return { dir: p.dir, lines }
}

test('a move to building from the command line exits 1 and appends nothing', async () => {
  const { dir, lines } = await board([planned('w/01', 'One')])
  const result = await werk(dir, ['ticket', 'move', 'w/01', 'building', '--reason', 'go'])
  expect(result.code).toBe(1)
  expect(result.err).toContain('only to blocked or ready')
  expect(lines()).toBe(1)
})

test('a move to blocked with an empty reason is refused with the rule, and a call with no reason flag is a usage error', async () => {
  const { dir, lines } = await board([planned('w/01', 'One')])
  const empty = await werk(dir, ['ticket', 'move', 'w/01', 'blocked', '--reason', ''])
  expect(empty.code).toBe(1)
  expect(empty.err).toContain('needs a reason that is not empty')
  expect((await werk(dir, ['ticket', 'move', 'w/01', 'blocked'])).code).toBe(2)
  expect(lines()).toBe(1)
})

test('a move prints the column after the change, and the ticket moves back with a reason', async () => {
  const { dir } = await board([planned('w/01', 'One')])
  expect((await werk(dir, ['ticket', 'move', 'w/01', 'blocked', '--reason', 'waits for a person'])).out).toBe('w/01 is in blocked\n')
  expect((await werk(dir, ['ticket', 'move', 'w/01', 'ready', '--reason', 'answered'])).out).toBe('w/01 is in ready\n')
  const again = await werk(dir, ['ticket', 'move', 'w/01', 'ready', '--reason', 'again'])
  expect(again.code).toBe(1)
  expect(again.err).toContain('no move from ready to ready')
})

test('an archive and a restore each print the column, and the list shows the archiving actor and reason', async () => {
  const { dir } = await board([planned('w/01', 'One'), planned('w/02', 'Two', ['w/01'])])
  const archived = await werk(dir, ['ticket', 'archive', 'w/02', '--reason', 'no longer needed'], { WERK_ACTOR: 'eryk' })
  expect(archived).toMatchObject({ out: 'w/02 archived from blocked\n', code: 0 })
  const list = await werk(dir, ['ticket', 'list'])
  expect(list.out).toContain('archived (1)\n  w/02  Two  [blocked]  archived by eryk: no longer needed')
  expect(list.out).toContain('ready (1)\n  w/01  One')
  const twice = await werk(dir, ['ticket', 'archive', 'w/02', '--reason', 'again'])
  expect(twice.code).toBe(1)
  expect(twice.err).toContain('archived already')
  expect((await werk(dir, ['ticket', 'restore', 'w/02', '--reason', 'needed after all'])).out).toBe('w/02 restored to blocked\n')
  expect((await werk(dir, ['ticket', 'list'])).out).toContain('archived (0)')
  expect((await werk(dir, ['ticket', 'restore', 'w/02', '--reason', 'x'])).err).toContain('is not archived')
})

test('a restore by number works for one archived ticket and is refused when the number fits two', async () => {
  const { dir, lines } = await board([planned('a/04', 'A'), planned('b/04', 'B'), planned('b/05', 'C')])
  for (const id of ['a/04', 'b/04', 'b/05']) await werk(dir, ['ticket', 'archive', id, '--reason', 'r'])
  const before = lines()
  const refused = await werk(dir, ['ticket', 'restore', '4', '--reason', 'r'])
  expect(refused.code).toBe(1)
  expect(refused.err).toContain('more than one archived ticket')
  expect(lines()).toBe(before)
  expect((await werk(dir, ['ticket', 'restore', '5', '--reason', 'r'])).out).toBe('b/05 restored to ready\n')
})

test('a replan of a ready ticket changes its title and keeps its column; a replan of a done ticket is set aside and named in the list', async () => {
  const done = [
    { type: 'board:moved', at, actor: 'x', id: 'w/02', to: 'building', maker: 'trigger', reason: '' },
    { type: 'board:moved', at, actor: 'x', id: 'w/02', to: 'merging', maker: 'builder-loop', reason: '' },
    { type: 'board:moved', at, actor: 'x', id: 'w/02', to: 'done', maker: 'merge-loop', reason: '' },
  ]
  const { dir } = await board([planned('w/01', 'Old'), planned('w/02', 'Two'), ...done, planned('w/01', 'New'), planned('w/02', 'Changed')])
  const list = (await werk(dir, ['ticket', 'list'])).out
  expect(list).toContain('ready (1)\n  w/01  New')
  expect(list).toContain('done (1)\n  w/02  Two')
  expect(list).toContain('set aside (1)\n  line 7: board:planned w/02: w/02 is in done')
})

test('the ticket verb lists its subverbs from the registered ones, and a wrong call is a usage error', async () => {
  const { dir } = await board()
  const help = await werk(dir, ['ticket'])
  expect(help.code).toBe(0)
  for (const name of ['list', 'move', 'archive', 'restore', 'place', 'check', 'cause']) expect(help.out).toContain(`  ${name}`)
  expect((await werk(dir, ['help'])).out).toContain('ticket <archive|cause|check|list|move|place|restore>')
  expect((await werk(dir, ['ticket', 'bogus'])).code).toBe(2)
  const bad = await werk(dir, ['ticket', 'move', 'w/01'])
  expect(bad.code).toBe(2)
  expect(bad.err).toContain('usage: werk ticket move')
  expect((await werk(dir, ['ticket', 'list', '--nope'])).code).toBe(2)
})

function repoAt(parent: string, name: string, branch: string, commit: boolean) {
  const dir = join(parent, name)
  mkdirSync(dir)
  Bun.spawnSync(['git', 'init', '-q', '-b', branch], { cwd: dir })
  if (commit) {
    writeFileSync(join(dir, 'a'), 'a')
    Bun.spawnSync(['git', 'add', 'a'], { cwd: dir })
    Bun.spawnSync(['git', '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'a'], { cwd: dir })
  }
  return dir
}

test('werk target refuses a subfolder and a repository with no main line, accepts an empty repository whose HEAD names main, and prints it', async () => {
  const { dir, lines } = await board()
  expect((await werk(dir, ['target'])).out).toContain('no target')
  const repos = join(dir, '..', 'repos')
  mkdirSync(repos)
  const top = repoAt(repos, 'full', 'main', true)
  mkdirSync(join(top, 'sub'))
  const sub = await werk(dir, ['target', join(top, 'sub')])
  expect(sub.code).toBe(1)
  expect(sub.err).toContain('inside the git repository')
  const noMain = await werk(dir, ['target', repoAt(repos, 'dev', 'dev', true)])
  expect(noMain.code).toBe(1)
  expect(noMain.err).toContain('no main line')
  expect(lines()).toBe(0)

  const empty = repoAt(repos, 'empty', 'main', false)
  expect((await werk(dir, ['target', empty])).out).toBe(`target is ${empty}\n`)
  expect((await werk(dir, ['target'])).out).toBe(`${empty}\n`)
  const other = repoAt(repos, 'other', 'master', true)
  await werk(dir, ['target', other])
  expect((await werk(dir, ['target'])).out).toBe(`${other}\n`)
  expect((await werk(dir, ['target', 'a', 'b'])).code).toBe(2)
})

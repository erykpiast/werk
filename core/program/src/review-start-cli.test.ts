import { afterEach, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readRecords, type Script, type Step } from '@werk/fake-agent'
import { createFileStore } from '@werk/store-file'
import { mapPaths } from './mapfolder.ts'
import { result } from './run-testkit.ts'
import { serve, tmpProject, werk } from './testkit.ts'

const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

const at = '2026-01-01T00:00:00Z'
const base = { at, actor: 't' }
const empty = { body: '', whyNot: '', url: '', finding: '', noBasis: '', unchallenged: '', obligation: '' }
const kill = { form: 'revisit', source: '', metric: '', threshold: '', window: '', minSample: 0, text: '', reason: '', reviewDate: '', fallback: '' }

/** A real decided card under what. Each card in `deps` is linked with a reason before the card is decided. */
const decided = (id: string, deps: string[] = []) => [
  { ...base, ...empty, type: 'map:node-added', id, kind: 'card', title: id, why: 'w', status: 'open', who: 'me', parent: 'what' },
  ...deps.map((to) => ({ ...base, type: 'map:linked', from: id, to, link: 'depends_on', why: `${id} takes ${to}` })),
  { ...base, type: 'map:kill-added', id, ...kill },
  { ...base, type: 'map:status-set', id, status: 'decided' },
  { ...base, type: 'map:accepted', id },
]

/** A served project whose cards are a, and b that depends on a, with a reviewer that plays the given replies. */
async function open(reviewer: Step[][]) {
  const project = tmpProject('proj')
  cleanups.push(project.dispose)
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'werk-review-')))
  cleanups.push(() => rmSync(scratch, { recursive: true, force: true }))
  const scriptPath = join(scratch, 'script.json')
  writeFileSync(scriptPath, JSON.stringify({ roles: { reviewer: { replies: reviewer } } } satisfies Script))
  const env = { WERK_FAKE_SCRIPT: scriptPath }
  const server = await serve(project.dir, [], { env })
  cleanups.push(server.stop)
  mkdirSync(mapPaths(project.dir).folder, { recursive: true })
  await createFileStore(mapPaths(project.dir).log).append([...decided('a'), ...decided('b', ['a'])] as never)
  const run = (...args: string[]) => werk(project.dir, args, env)
  const until = async <T>(read: () => Promise<T | undefined | false> | T | undefined | false, what: string, ms = 12000): Promise<T> => {
    const deadline = Date.now() + ms
    for (;;) {
      const value = await read()
      if (value) return value
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
      await Bun.sleep(25)
    }
  }
  const staged = async () => {
    expect((await run('propose', 'a', '--why', 'Changed.')).code).toBe(0)
    const started = Date.now()
    const accepted = await run('accept', 'a', '--actor', 'you')
    expect(accepted.code).toBe(0)
    return Date.now() - started
  }
  const page = async () => (await fetch(`${server.url}/map/b`)).text()
  return { ...project, run, until, staged, page, url: server.url, scriptPath, paths: mapPaths(project.dir) }
}

const launches = (scriptPath: string) => readRecords(scriptPath).filter((r) => r.kind === 'launch' && r.role === 'reviewer')

test('the accept of an amend starts a reviewer with the role reviewer and the fixed model, and names the marked card and the process in the live record', async () => {
  const p = await open([[{ wait: 400 }, result()]])
  await p.staged()
  const launch = await p.until(() => launches(p.scriptPath)[0], 'the reviewer to start')
  const args = launch.args ?? []
  expect(args[args.indexOf('--model') + 1]).toBe('claude-sonnet-5-5[1m]')
  expect(args[args.indexOf('--effort') + 1]).toBe('high')
  expect(args[args.indexOf('--permission-mode') + 1]).toBe('auto')
  expect(args[args.indexOf('--allowedTools') + 1]).toBe('Bash(werk:*)')
  expect(JSON.parse(args[args.indexOf('--settings') + 1] ?? '{}')).toEqual({ advisorModel: 'claude-opus-5-5' })
  const record = JSON.parse(readFileSync(p.paths.reviewLive, 'utf8')) as { cards: string[]; pid: number; at: string }
  expect(record).toMatchObject({ cards: ['b'], pid: expect.any(Number) })
  const message = await p.until(() => readRecords(p.scriptPath).find((r) => r.kind === 'message' && r.role === 'reviewer'), 'the message')
  expect(message.text).toContain('The amend of #a marked this card stale: #b.')
})

test('a reviewer that confirms clears the mark, and the process output goes to a file in the map folder', async () => {
  const p = await open([[{ run: 'werk rederive b --confirm a' }, result()]])
  await p.staged()
  await p.until(async () => !(await p.run('stale')).out.includes('#b'), 'the confirm to clear the mark')
  expect(existsSync(p.paths.reviewLog)).toBe(true)
  const ran = await p.until(() => readRecords(p.scriptPath).find((r) => r.kind === 'run'), 'the command to end')
  expect(ran.code).toBe(0)
})

test('a reviewer that proposes an amend leaves the mark and stages a proposal for the person', async () => {
  const p = await open([[{ run: 'werk propose b --why "New reason."' }, result()]])
  await p.staged()
  await p.until(async () => readRecords(p.scriptPath).some((r) => r.kind === 'run'), 'the reviewer to propose')
  expect((await p.run('stale')).out).toContain('#b')
  const shown = (await p.run('show', 'b')).out
  expect(shown).toContain('New reason.')
  expect(shown).toContain('pending: a change that the person accepts or discards')
})

test('the card page shows the under-review tag while the reviewer runs and not after it exits', async () => {
  const p = await open([[{ wait: 1500 }, { run: 'werk rederive b --confirm a' }, result()]])
  await p.staged()
  await p.until(async () => (await p.page()).includes('data-tag="under-review"'), 'the tag')
  expect(await p.page()).toContain('data-tag="stale"')
  await p.until(async () => !(await p.page()).includes('data-tag="under-review"'), 'the tag to go')
  expect(await p.page()).not.toContain('data-tag="stale"')
})

test('an accept that marks no card, and an accept of a new card, start no reviewer', async () => {
  const p = await open([[result()]])
  expect((await p.run('add', 'n', '--title', 'N')).code).toBe(0)
  expect((await p.run('accept', 'n', '--actor', 'you')).code).toBe(0)
  expect((await p.run('propose', 'b', '--why', 'Changed.')).code).toBe(0)
  expect((await p.run('accept', 'b', '--actor', 'you')).code).toBe(0)
  await Bun.sleep(300)
  expect(launches(p.scriptPath)).toHaveLength(0)
  expect(existsSync(p.paths.reviewLive)).toBe(false)
})

test('a later start replaces the record', async () => {
  const p = await open([
    [{ wait: 300 }, result()],
    [{ wait: 300 }, result()],
  ])
  await p.staged()
  const first = JSON.parse(readFileSync(p.paths.reviewLive, 'utf8')) as { pid: number }
  expect((await p.run('propose', 'a', '--why', 'Changed again.')).code).toBe(0)
  expect((await p.run('accept', 'a', '--actor', 'you')).code).toBe(0)
  const second = JSON.parse(readFileSync(p.paths.reviewLive, 'utf8')) as { pid: number }
  expect(second.pid).not.toBe(first.pid)
})

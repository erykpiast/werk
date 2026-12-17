import { afterEach, expect, test } from 'bun:test'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createFileStore } from '@werk/store-file'
import { mapPaths, planPaths } from './mapfolder.ts'
import { serve, tmpProject, werk } from './testkit.ts'

const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

const at = '2026-01-01T00:00:00Z'

const decidedCard = (id: string, parent: string) => [
  {
    type: 'map:node-added',
    at,
    actor: 't',
    id,
    kind: 'card',
    title: id,
    why: 'w',
    body: '',
    status: 'open',
    who: 'me',
    parent,
    whyNot: '',
    url: '',
    finding: '',
    noBasis: '',
    unchallenged: '',
    obligation: '',
  },
  { type: 'map:accepted', at, actor: 't', id },
  {
    type: 'map:kill-added',
    at,
    actor: 't',
    id,
    form: 'revisit',
    source: '',
    metric: '',
    threshold: '',
    window: '',
    minSample: 0,
    text: '',
    reason: '',
    reviewDate: '',
    fallback: '',
  },
  { type: 'map:status-set', at, actor: 't', id, status: 'decided' },
]

const TICKET = `title: A ticket\ncites: app\nblocked_by: \nstories: 1\ntouches: board\n\n## What to build\n\nText.\n\n## Acceptance criteria\n\n- [ ] One.\n\n## Checks\n\n- \`make test\`\n`

/** A project with the decided card `app` and its ticket app/01 placed in ready. No server runs when it returns. */
async function placed() {
  const p = tmpProject('proj')
  cleanups.push(p.dispose)
  const server = await serve(p.dir)
  await createFileStore(mapPaths(p.dir).log).append(decidedCard('app', 'what') as never)
  const paths = planPaths(p.dir, 'app')
  mkdirSync(paths.tickets, { recursive: true })
  writeFileSync(join(paths.tickets, '01-a.md'), TICKET)
  writeFileSync(paths.spec, '## User stories\n\n1. One.\n')
  expect((await werk(p.dir, ['ticket', 'place', 'app'])).code).toBe(0)
  await server.stop()
  const lines = (file: string) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, unknown>)
  return { dir: p.dir, board: () => lines(mapPaths(p.dir).board), log: () => lines(mapPaths(p.dir).log) }
}

const append = (file: string, ...events: object[]) => appendFileSync(file, events.map((e) => `${JSON.stringify(e)}\n`).join(''))
const retitle = { type: 'map:retitled', at, actor: 't', id: 'app', title: 'A new title' }
const listed = async (dir: string) => (await werk(dir, ['ticket', 'list'])).out

test('a retitle of a cited card while no server runs blocks the ticket at the next start, and the blocking event names the log it read', async () => {
  const { dir, board, log } = await placed()
  append(mapPaths(dir).log, retitle)
  const server = await serve(dir)
  cleanups.push(server.stop)
  const list = await listed(dir)
  expect(list).toContain('blocked (1)\n  app/01  A ticket  — cited card changed: #app retitled')
  const marks = board().filter((e) => e.type === 'board:marked')
  expect(marks).toHaveLength(1)
  expect(marks[0]).toMatchObject({ id: 'app/01', log: { path: mapPaths(dir).log, events: log().length } })
  expect((marks[0]?.log as { cards: number } | undefined)?.cards ?? 0).toBeGreaterThan(1)
})

test('a note on a cited card moves nothing, and a second run of the watch for the same reason writes no second mark', async () => {
  const { dir, board } = await placed()
  const server = await serve(dir)
  cleanups.push(server.stop)
  expect((await werk(dir, ['say', 'app', 'a note'])).code).toBe(0)
  expect(await listed(dir)).toContain('ready (1)\n  app/01')
  expect(board().filter((e) => e.type === 'board:marked')).toHaveLength(0)
  append(mapPaths(dir).log, retitle)
  await werk(dir, ['say', 'app', 'a second note'])
  await werk(dir, ['say', 'app', 'a third note'])
  expect(board().filter((e) => e.type === 'board:marked')).toHaveLength(1)
})

test('a reopen during a running run marks nothing until the run ends, and the first log write after it blocks the ticket', async () => {
  const { dir, board } = await placed()
  const server = await serve(dir)
  cleanups.push(server.stop)
  append(mapPaths(dir).board, { type: 'board:run-started', at, actor: 'loop', run: 'app-r1', subtree: 'app', pid: process.pid, commit: 'abc' })
  expect((await werk(dir, ['reopen', 'app', '--reason', 'invalidated', '--why', 'wrong'])).code).toBe(0)
  await werk(dir, ['say', 'app', 'during the run'])
  expect(await listed(dir)).toContain('ready (1)\n  app/01')
  append(mapPaths(dir).board, { type: 'board:run-ended', at, actor: 'loop', run: 'app-r1', digest: 'd' })
  await werk(dir, ['say', 'app', 'after the run'])
  expect(await listed(dir)).toContain('blocked (1)\n  app/01  A ticket  — cited card changed: #app reopened as invalidated')
  expect(board().filter((e) => e.type === 'board:marked')).toHaveLength(1)
})

test('a marked ticket cannot be moved back to ready by hand', async () => {
  const { dir } = await placed()
  append(mapPaths(dir).log, retitle)
  const server = await serve(dir)
  cleanups.push(server.stop)
  const moved = await werk(dir, ['ticket', 'move', 'app/01', 'ready', '--reason', 'looks fine'])
  expect(moved.code).not.toBe(0)
  expect(moved.err).toContain('changed cited card')
  expect(await listed(dir)).toContain('blocked (1)\n  app/01')
})

test('a place that records the new versions clears the mark', async () => {
  const { dir } = await placed()
  append(mapPaths(dir).log, retitle)
  const server = await serve(dir)
  cleanups.push(server.stop)
  expect((await werk(dir, ['ticket', 'place', 'app'])).code).toBe(0)
  expect((await werk(dir, ['ticket', 'move', 'app/01', 'ready', '--reason', 'checked'])).code).toBe(0)
  expect(await listed(dir)).toContain('ready (1)\n  app/01')
})

test('a card added under a subtree with open tickets re-runs the cards-cited check, reported and blocking nothing', async () => {
  const { dir, board } = await placed()
  const server = await serve(dir)
  cleanups.push(server.stop)
  expect((await werk(dir, ['add', 'app-child', '--title', 'Child', '--why', 'w', '--parent', 'app', '--status', 'open', '--who', 'me'])).code).toBe(0)
  const rechecks = board().filter((e) => e.type === 'board:cards-rechecked')
  expect(rechecks).toHaveLength(1)
  expect(rechecks[0]).toMatchObject({ subtree: 'app', card: 'app-child' })
  expect(await listed(dir)).toContain('ready (1)\n  app/01')
})

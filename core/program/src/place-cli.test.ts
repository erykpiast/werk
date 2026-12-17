import { afterEach, expect, test } from 'bun:test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createFileStore } from '@werk/store-file'
import { mapPaths, planPaths } from './mapfolder.ts'
import { serve, tmpProject, werk } from './testkit.ts'

const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

const at = '2026-01-01T00:00:00Z'

/** The events of a real decided card: added, accepted, a kill criterion, then decided. */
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

const ticket = (over: { title?: string; cites?: string; blocked_by?: string; stories?: string } = {}) => {
  const { title = 'A ticket', cites = 'app', blocked_by = '', stories = '1' } = over
  return `title: ${title}\ncites: ${cites}\nblocked_by: ${blocked_by}\nstories: ${stories}\ntouches: board\n\n## What to build\n\nText.\n\n## Acceptance criteria\n\n- [ ] One.\n\n## Checks\n\n- \`make test\`\n`
}

/** A served project that holds the decided card `app`, and the tickets and spec of that subtree. */
async function project(files: Record<string, string>, spec: string | undefined = '## User stories\n\n1. One.\n2. Two.\n') {
  const p = tmpProject('proj')
  cleanups.push(p.dispose)
  const server = await serve(p.dir)
  cleanups.push(server.stop)
  await createFileStore(mapPaths(p.dir).log).append(decidedCard('app', 'what') as never)
  const paths = planPaths(p.dir, 'app')
  mkdirSync(paths.tickets, { recursive: true })
  for (const [name, text] of Object.entries(files)) writeFileSync(join(paths.tickets, name), text)
  if (spec !== undefined) writeFileSync(paths.spec, spec)
  const board = () =>
    readFileSync(mapPaths(p.dir).board, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, unknown>)
  return { dir: p.dir, paths, board }
}

const listed = async (dir: string) => (await werk(dir, ['ticket', 'list'])).out

test('a check of a folder with one bad ticket prints its failure line and exits 1, and a missing spec file exits 2', async () => {
  const { paths, dir } = await project({ '01-a.md': ticket(), '02-b.md': 'nothing here' })
  const result = await werk(dir, ['ticket', 'check', paths.tickets, '--cards', 'app'])
  expect(result.code).toBe(1)
  expect(result.out).toContain('02-b.md: shape: title: the header line "title:" is missing')
  expect(result.out).toContain('ticket check: ')
  expect(result.out).toContain('stories check skipped: no spec')
  const missing = await werk(dir, ['ticket', 'check', paths.tickets, '--spec', join(dir, 'nope.md')])
  expect(missing.code).toBe(2)
  expect(missing.err).toContain('cannot read the spec')
  expect((await werk(dir, ['ticket', 'check', join(dir, 'no-folder')])).code).toBe(2)
})

test('a check passes with exit 0 and checks the stories against a given spec', async () => {
  const { paths, dir } = await project({ '01-a.md': ticket({ stories: '1, 2' }) })
  const ok = await werk(dir, ['ticket', 'check', paths.tickets, '--cards', 'app', '--spec', paths.spec])
  expect(ok).toMatchObject({ code: 0, out: 'ticket check: 1 tickets pass\n' })
  const empty = join(dir, 'empty-spec.md')
  writeFileSync(empty, 'No stories.\n')
  expect((await werk(dir, ['ticket', 'check', paths.tickets, '--spec', empty])).code).toBe(2)
})

test('a place puts a ticket that waits on another in blocked, and the other in ready, each with the versions of its cited cards', async () => {
  const { dir, board } = await project({ '01-a.md': ticket(), '02-b.md': ticket({ title: 'Second', blocked_by: '1', stories: '2' }) })
  const result = await werk(dir, ['ticket', 'place', 'app'])
  expect(result.code).toBe(0)
  const list = await listed(dir)
  expect(list).toContain('ready (1)\n  app/01  A ticket')
  expect(list).toContain('blocked (1)\n  app/02  Second  — waits for app/01')
  const planned = board().filter((e) => e.type === 'board:planned')
  expect(planned.map((e) => e.cites)).toEqual([{ app: 6 }, { app: 6 }])
  expect(planned[1]).toMatchObject({ blockedBy: ['app/01'], touches: ['board'] })
})

test('a ticket that fails its own checks is not placed, the others are, and the call exits 1', async () => {
  const { dir } = await project({ '01-a.md': ticket(), '02-b.md': 'broken', '03-c.md': ticket({ stories: '2' }) })
  const result = await werk(dir, ['ticket', 'place', 'app'])
  expect(result.code).toBe(1)
  expect(result.out).toContain('02-b.md: shape')
  const list = await listed(dir)
  expect(list).toContain('ready (2)\n  app/01  A ticket\n  app/03  A ticket')
  expect(list).not.toContain('app/02')
})

test('a ticket that names a blocker outside the set goes to blocked with the check as its reason, and the call exits 1', async () => {
  const { dir } = await project({ '01-a.md': ticket({ blocked_by: '7', stories: '1, 2' }) })
  const result = await werk(dir, ['ticket', 'place', 'app'])
  expect(result.code).toBe(1)
  expect(await listed(dir)).toContain('blocked (1)\n  app/01  A ticket  — blocked-by: 01-a.md is blocked by 7, which is not a ticket of the set')
})

test('a failed stories check and a failed cards-cited check are reported and block no ticket', async () => {
  const { dir } = await project({ '01-a.md': ticket({ cites: 'other', stories: '1' }) })
  const result = await werk(dir, ['ticket', 'place', 'app'])
  expect(result.code).toBe(1)
  expect(result.out).toContain('ticket set: cards-cited: cites: no ticket cites: app')
  expect(result.out).toContain('ticket set: stories-delivered: stories: no ticket delivers story 2')
  expect(await listed(dir)).toContain('ready (1)\n  app/01')
})

test('a place of the same subtree again rewrites a ready ticket and keeps its column, and a blocked one stays blocked', async () => {
  const { dir, paths } = await project({ '01-a.md': ticket({ stories: '1, 2' }) })
  await werk(dir, ['ticket', 'place', 'app'])
  await werk(dir, ['ticket', 'move', 'app/01', 'blocked', '--reason', 'waits for a person'])
  writeFileSync(join(paths.tickets, '01-a.md'), ticket({ title: 'Renamed', stories: '1, 2' }))
  expect((await werk(dir, ['ticket', 'place', 'app'])).code).toBe(0)
  expect(await listed(dir)).toContain('blocked (1)\n  app/01  Renamed  — waits for a person')
  await werk(dir, ['ticket', 'move', 'app/01', 'ready', '--reason', 'answered'])
  writeFileSync(join(paths.tickets, '01-a.md'), ticket({ title: 'Again', stories: '1, 2' }))
  await werk(dir, ['ticket', 'place', 'app'])
  expect(await listed(dir)).toContain('ready (1)\n  app/01  Again')
})

test('an archived file is skipped, its number still counts as a blocker, and a ticket that was moved on is kept as it is', async () => {
  const { dir, paths } = await project({ '01-a.md': ticket({ stories: '1' }), '02-b.md': ticket({ blocked_by: '1', stories: '2' }) })
  await werk(dir, ['ticket', 'place', 'app'])
  await werk(dir, ['ticket', 'archive', 'app/01', '--reason', 'not needed'])
  writeFileSync(join(paths.tickets, '01-a.md'), 'now broken text')
  const result = await werk(dir, ['ticket', 'place', 'app'])
  expect(result.out).not.toContain('01-a.md')
  // An archived ticket is no cover: story 1 has no ticket now, and the missing blocker 1 is still a known one.
  expect(result.out).toContain('no ticket delivers story 1')
  expect(result.out).not.toContain('blocked-by')
  expect(await listed(dir)).toContain('archived (1)\n  app/01')
})

test('a proposed card is not a card to cite', async () => {
  const { dir } = await project({ '01-a.md': ticket({ stories: '1, 2' }) })
  const ghost = decidedCard('ghosted', 'app').slice(0, 1)
  await createFileStore(mapPaths(dir).log).append(ghost as never)
  expect((await werk(dir, ['ticket', 'place', 'app'])).code).toBe(0)
})

test('the one-ticket form runs that ticket own checks only, and replans no other ticket', async () => {
  const { dir, paths, board } = await project({ '01-a.md': ticket(), '02-b.md': ticket({ blocked_by: '9' }) })
  const one = await werk(dir, ['ticket', 'place', 'app', '--ticket', '02-b.md'])
  expect(one).toMatchObject({ code: 0, out: 'app/02 is in blocked\n' })
  expect(board().filter((e) => e.type === 'board:planned')).toHaveLength(1)
  writeFileSync(join(paths.tickets, '01-a.md'), 'broken')
  const bad = await werk(dir, ['ticket', 'place', 'app', '--ticket', '01-a.md'])
  expect(bad.code).toBe(1)
  expect(bad.out).toContain('01-a.md: shape')
  expect((await werk(dir, ['ticket', 'place', 'app', '--ticket', '../x.md'])).code).toBe(1)
})

test('a place of a card that is not in the map, or of a subtree with no ticket folder, is refused', async () => {
  const { dir } = await project({})
  expect((await werk(dir, ['ticket', 'place', 'nothing'])).err).toContain('no card #nothing')
  await createFileStore(mapPaths(dir).log).append(decidedCard('bare', 'what') as never)
  expect((await werk(dir, ['ticket', 'place', 'bare'])).err).toContain('no ticket folder')
})

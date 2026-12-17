import { afterEach, expect, test } from 'bun:test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createFileStore } from '@werk/store-file'
import { EVENTS_PATH } from '@werk/wire'
import { startCore } from './core.ts'
import { createMap, mapPaths, planPaths } from './mapfolder.ts'
import { testPorts, tmpProject } from './testkit.ts'
import { call, type WireError } from './wire-client.ts'

const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

const at = '2026-01-01T00:00:00Z'
const planned = (id: string, title: string, blockedBy: string[] = []) => ({ type: 'board:planned', at, actor: 'plan', id, title, blockedBy })
const runStarted = (run: string, subtree: string, pid: number) => ({ type: 'board:run-started', at, actor: 'loop', run, subtree, pid, commit: 'abc' })

const TICKET = `title: One
cites: how
blocked_by:
stories: 1
touches: board view

## What to build

Show the board.

## Acceptance criteria

- [ ] The board shows five columns.

## Checks

- \`make test\`
`

/** A served core whose board log holds the given events. */
async function open(events: Record<string, unknown>[]) {
  const project = tmpProject('shop')
  cleanups.push(project.dispose)
  await createMap(project.dir)
  await createFileStore(mapPaths(project.dir).board).append(events as never)
  const core = await startCore({ root: project.dir, ports: testPorts() })
  cleanups.push(() => core.stop())
  return { core, dir: project.dir }
}

const order = async (url: string) => (await call(url, 'board.list', {})).tickets.map((ticket) => ticket.id)
const failure = async (promise: Promise<unknown>): Promise<WireError | undefined> =>
  promise.then(
    () => undefined,
    (e: WireError) => e,
  )
const refusal = async (promise: Promise<unknown>) => {
  const error = await failure(promise)
  expect(error?.code).toBe('refused')
  return error?.message ?? ''
}

test('a reorder of two ready tickets changes the order the board lists, and a ticket that is not ready is refused', async () => {
  const { core } = await open([planned('w/01', 'One'), planned('w/02', 'Two'), planned('w/03', 'Three', ['w/01'])])
  await call(core.url, 'board.reorder', { id: 'w/02', before: 'w/01', actor: 'you' })
  expect(await order(core.url)).toEqual(['w/02', 'w/01', 'w/03'])
  await call(core.url, 'board.reorder', { id: 'w/02', actor: 'you' })
  expect(await order(core.url)).toEqual(['w/01', 'w/03', 'w/02'])
  expect(await refusal(call(core.url, 'board.reorder', { id: 'w/03', actor: 'you' }))).toContain('only a ready ticket')
  expect(await order(core.url)).toEqual(['w/01', 'w/03', 'w/02'])
})

test('a trigger inside an active run moves a ready ticket to building, and outside a run it is refused and nothing moves', async () => {
  const { core } = await open([
    planned('w/01', 'One'),
    planned('w/02', 'Two', ['w/01']),
    planned('x/01', 'Elsewhere'),
    runStarted('r1', 'w', process.pid),
    { type: 'board:run-ended', at, actor: 'loop', run: 'r1', digest: 'done' },
    runStarted('r2', 'x', 999999999),
  ])
  expect(await refusal(call(core.url, 'board.trigger', { id: 'w/01', actor: 'you' }))).toContain('nothing builds outside a run')
  expect(await refusal(call(core.url, 'board.trigger', { id: 'x/01', actor: 'you' }))).toContain('nothing builds outside a run')
  const { tickets } = await call(core.url, 'board.list', {})
  expect(tickets.map((ticket) => ticket.column)).toEqual(['ready', 'blocked', 'ready'])
})

test('a trigger inside a run starts the ready ticket early as a trigger move by the person, and a ticket that is not ready is refused', async () => {
  const { core, dir } = await open([planned('w/01', 'One'), planned('w/02', 'Two', ['w/01']), runStarted('r1', 'w', process.pid)])
  const { ticket } = await call(core.url, 'board.trigger', { id: 'w/01', actor: 'you' })
  expect(ticket.column).toBe('building')
  const moved = (await Bun.file(mapPaths(dir).board).text())
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .at(-1)
  expect(moved).toMatchObject({ type: 'board:moved', id: 'w/01', to: 'building', maker: 'trigger' })
  expect(moved.actor).toStartWith('person:')
  expect(await refusal(call(core.url, 'board.trigger', { id: 'w/02', actor: 'you' }))).toContain('only a ready ticket is triggered')
})

test('an archive from the page records the person with the reason, and an empty reason is refused', async () => {
  const { core } = await open([planned('w/01', 'One')])
  expect(await refusal(call(core.url, 'board.archive', { id: 'w/01', reason: '  ', actor: 'you' }))).toContain('needs a reason')
  const { ticket } = await call(core.url, 'board.archive', { id: 'w/01', reason: 'not needed', actor: 'you' })
  expect(ticket.archived?.reason).toBe('not needed')
  expect(ticket.archived?.by).toStartWith('person:')
  expect((await failure(call(core.url, 'board.archive', { id: 'w/02', reason: 'x', actor: 'plan' })))?.code).toBe('refused')
})

test('the drawer read holds the brief, the live log of an open session, and the decisions of the builds', async () => {
  const { core, dir } = await open([
    planned('w/01', 'One'),
    planned('w/02', 'Two'),
    runStarted('r1', 'w', process.pid),
    { type: 'board:moved', at, actor: 'x', id: 'w/01', to: 'building', maker: 'trigger', reason: '' },
    { type: 'board:obligation-opened', at, actor: 'loop', id: 'w/01', run: 'r1', obligation: 'o1', cards: ['how'] },
    { type: 'board:session-started', at, actor: 'loop', id: 'w/01', session: 's1', pid: process.pid, log: 'transcripts/s1.jsonl' },
  ])
  const tickets = planPaths(dir, 'w').tickets
  mkdirSync(tickets, { recursive: true })
  writeFileSync(join(tickets, '01-one.md'), TICKET)
  mkdirSync(mapPaths(dir).transcripts, { recursive: true })
  writeFileSync(join(mapPaths(dir).folder, 'transcripts', 's1.jsonl'), `${JSON.stringify({ at, type: 'text', text: 'hi' })}\n`)

  const detail = await call(core.url, 'board.ticket', { id: 'w/01' })
  expect(detail.brief).toEqual({
    whatToBuild: 'Show the board.',
    criteria: ['The board shows five columns.'],
    cites: ['how'],
    touches: ['board view'],
    checks: ['test'],
  })
  expect(detail.log).toEqual([JSON.stringify({ at, type: 'text', text: 'hi' })])
  expect(detail.decisions).toEqual({ started: true, cards: [], followed: [] })

  const idle = await call(core.url, 'board.ticket', { id: 'w/02' })
  expect(idle.brief).toBeNull()
  expect(idle.log).toEqual([])
  expect(idle.decisions.started).toBe(false)
  expect((await failure(call(core.url, 'board.ticket', { id: 'w/09' })))?.code).toBe('not-found')
})

test('every board write tells the open event streams with a bare board signal', async () => {
  const { core } = await open([planned('w/01', 'One'), planned('w/02', 'Two')])
  const response = await fetch(`${core.url}${EVENTS_PATH}?from=${Number.MAX_SAFE_INTEGER}`)
  const reader = (response.body as ReadableStream<Uint8Array>).getReader()
  const decoder = new TextDecoder()
  let seen = ''
  const read = (async () => {
    while (!seen.includes('event: board')) seen += decoder.decode((await reader.read()).value)
  })()
  await call(core.url, 'board.reorder', { id: 'w/02', before: 'w/01', actor: 'you' })
  await Promise.race([read, Bun.sleep(5000)])
  await reader.cancel()
  expect(seen).toContain('event: board\ndata: {}')
})

test('the drawer read holds each build of the ticket with its steps, the output of a red check, the findings of a review and the grade of each pass', async () => {
  const { core, dir } = await open([
    planned('w/01', 'One'),
    planned('w/02', 'Two'),
    { type: 'board:moved', at: '2026-01-01T00:00:01Z', actor: 'x', id: 'w/01', to: 'building', maker: 'trigger', reason: '' },
    { type: 'board:build-started', at, actor: 'loop', id: 'w/01', run: 'r1', cap: 5 },
    {
      type: 'board:graded',
      at,
      actor: 'loop',
      id: 'w/01',
      pass: 1,
      lines: [{ item: 'scope', score: 2, gap: 'too much', decision: false, regression: false, passed: false }],
      missing: [],
    },
  ])
  const pipeline = createFileStore(mapPaths(dir).pipelineLog)
  const ev = (type: string, fields: Record<string, unknown>) => ({ type, at, actor: 'agent', run: 'r1', ...fields })
  mkdirSync(join(mapPaths(dir).folder, 'checks'), { recursive: true })
  mkdirSync(mapPaths(dir).transcripts, { recursive: true })
  writeFileSync(join(mapPaths(dir).folder, 'checks', 'r1.w-01.b1.p1.check-lint.txt'), 'x'.repeat(7000) + '\n3 issues')
  writeFileSync(
    join(mapPaths(dir).folder, 'transcripts', 'r1.w-01.b1.p1.review.txt'),
    `${JSON.stringify({ area: 'design', severity: 'HIGH', file: 'a.ts', line: 3, impact: 'It breaks.', fix: 'Fix it.' })}\nnot a finding`,
  )
  await pipeline.append([
    ev('pipeline:started', { step: 'w-01.b1', kind: 'build', label: 'build 1 of w/01' }),
    ev('pipeline:started', { step: 'w-01.b1.p1', kind: 'pass', parent: 'w-01.b1', pass: 1 }),
    ev('pipeline:started', { step: 'w-01.b1.p1.check-lint', kind: 'check', label: 'make lint', parent: 'w-01.b1.p1', pass: 1 }),
    ev('pipeline:ended', {
      step: 'w-01.b1.p1.check-lint',
      wallMs: 5,
      result: 'red',
      gate: 'check',
      cause: 'code',
      detail: 'checks/r1.w-01.b1.p1.check-lint.txt',
    }),
    ev('pipeline:started', { step: 'w-01.b1.p1.review', kind: 'review', parent: 'w-01.b1.p1', pass: 1 }),
    ev('pipeline:ended', { step: 'w-01.b1.p1.review', wallMs: 5, result: 'green', detail: 'transcripts/r1.w-01.b1.p1.review.txt' }),
    ev('pipeline:started', { step: 'w-01.b1.p1.check-test', kind: 'check', label: 'make test', parent: 'w-01.b1.p1', pass: 1 }),
    ev('pipeline:ended', { step: 'w-01.b1.p1.check-test', wallMs: 5, result: 'red', gate: 'check', cause: 'code', detail: '../outside.txt' }),
    ev('pipeline:ended', { step: 'w-01.b1.p1', wallMs: 9, result: 'red', gate: 'check', cause: 'code' }),
    ev('pipeline:ended', { step: 'w-01.b1', wallMs: 10, result: 'red', gate: 'build', cause: 'code' }),
    ev('pipeline:started', { step: 'w-01.b2', kind: 'build' }),
    ev('pipeline:started', { step: 'w-010.b1', kind: 'build' }),
  ] as never)

  const { builds, since } = await call(core.url, 'board.ticket', { id: 'w/01' })
  expect(since).toBe('2026-01-01T00:00:01Z')
  expect(builds.map((build) => [build.n, build.result, build.steps.length])).toEqual([
    [1, 'red', 4],
    [2, undefined, 0],
  ])
  const steps = builds[0]?.steps ?? []
  expect(steps.find((step) => step.id.endsWith('p1'))).toMatchObject({ kind: 'pass', pass: 1, result: 'red' })
  const lint = steps.find((step) => step.id.endsWith('check-lint'))
  expect(lint?.output?.length).toBe(6000)
  expect(lint?.output?.endsWith('3 issues')).toBe(true)
  expect(steps.find((step) => step.id.endsWith('review'))?.findings).toEqual(['- [HIGH] design, a.ts:3: It breaks. Fix: Fix it.'])
  // A detail path outside the map folder is not read.
  expect(steps.find((step) => step.id.endsWith('check-test'))?.output).toBeUndefined()
  expect(builds[0]?.grades).toEqual([
    { pass: 1, lines: [{ item: 'scope', score: 2, gap: 'too much', decision: false, regression: false, passed: false }], missing: [] },
  ])
  expect((await call(core.url, 'board.ticket', { id: 'w/02' })).builds).toEqual([])
})

import { afterEach, expect, test } from 'bun:test'
import { createFileStore } from '@werk/store-file'
import { mapPaths } from './mapfolder.ts'
import { reply, result, runProject, ticketText } from './run-testkit.ts'
import { isAlive } from './lock.ts'
import { call } from './wire-client.ts'

type Project = Awaited<ReturnType<typeof runProject>>
const projects: Project[] = []
afterEach(async () => {
  for (const p of projects.splice(0)) await p.cleanup()
})
const open = async (options: Parameters<typeof runProject>[0]) => {
  const p = await runProject({ unplaced: true, ...options })
  projects.push(p)
  return p
}
const GREEN = { test: 'true' }
const press = (p: Project, subtree = 'app') => call(p.url, 'plan.build', { subtree, actor: 'you' })
const HOLD = [{ wait: 60000 }, result()]

const alive = async (p: Project, what: string) =>
  p.until(async () => {
    const board = await p.board()
    return board.pulsing.includes('app/01') ? board : undefined
  }, what)

test('a press of Build places the ticket folder, starts the run and records the plan: the plan card shows building', async () => {
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [HOLD] })
  expect((await p.board()).tickets).toEqual([])
  const before = await call(p.url, 'plan.offer', { subtree: 'app' })
  expect(before).toMatchObject({ action: 'build', reason: null, cards: [], blockedBy: null, planning: null })

  const pressed = await press(p)
  expect(pressed).toMatchObject({ plan: 'plan-app', run: 'app.r1' })
  const board = await alive(p, 'the builder session to run')
  expect(board.tickets[0]).toMatchObject({ id: 'app/01', column: 'building', plan: 'plan-app' })
  const plan = board.plans[0]
  expect(plan).toMatchObject({ id: 'plan-app', subtree: 'app', step: 'placing', steps: [{ step: 'placing' }] })
  expect(plan?.stamp.commit).toMatch(/^[0-9a-f]{40}$/)
  expect(plan?.pid).toBe(board.runs[0]?.pid)
  expect(board.runs[0]).toMatchObject({ id: 'app.r1', plan: 'plan-app' })
  expect(board.livePlans).toEqual(['plan-app'])
  expect(board.liveRuns).toEqual(['app.r1'])

  // The control of the card is Resume and grey while the run lives; it names the run and links to the plan card.
  const during = await call(p.url, 'plan.offer', { subtree: 'app' })
  expect(during).toMatchObject({
    action: 'resume',
    reason: 'Blocked by the run on app',
    blockedBy: { run: 'app.r1', subtree: 'app', plan: 'plan-app' },
    planning: 'plan-app',
  })
})

test('a second start while the run lives is refused and names the run: a press, a resume and the run verb', async () => {
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [HOLD] })
  await press(p)
  await alive(p, 'the builder session to run')
  await expect(press(p)).rejects.toThrow('run app.r1 is in progress on #app')
  await expect(call(p.url, 'run.start', { subtree: 'app', actor: 'you' })).rejects.toThrow('run app.r1 is in progress on #app')
  const verb = await p.run(['run', 'app'])
  expect(verb.code).toBe(1)
  expect(verb.err).toContain('run app.r1 is in progress on #app')
})

test('a stop ends the whole process group, returns building tickets to ready and records a stopped end, and the control is Resume', async () => {
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [HOLD] })
  await press(p)
  const running = await alive(p, 'the builder session to run')
  const pid = running.plans[0]?.pid as number
  const builder = running.tickets[0]?.session?.pid as number
  expect(isAlive(builder)).toBe(true)

  const stopped = await call(p.url, 'plan.stop', { plan: 'plan-app', actor: 'you' })
  expect(stopped.lines).toEqual(['plan plan-app stopped'])
  expect(isAlive(pid)).toBe(false)
  expect(isAlive(builder)).toBe(false)
  const after = await p.until(async () => {
    const board = await p.board()
    return board.plans[0]?.endedAt ? board : undefined
  }, 'the stopped end')
  expect(after.plans[0]).toMatchObject({ pid: null, result: 'stopped', reason: 'stopped by a person' })
  expect(after.tickets[0]).toMatchObject({ column: 'ready' })
  expect(after.tickets[0]?.session).toBeUndefined()
  expect(after.livePlans).toEqual([])
  // Nothing is left to stop.
  await expect(call(p.url, 'plan.stop', { plan: 'plan-app', actor: 'you' })).rejects.toThrow('has no process that works')

  // The subtree has unfinished tickets: the control is Resume, there is no second Build, and a press is refused.
  expect(await call(p.url, 'plan.offer', { subtree: 'app' })).toMatchObject({ action: 'resume', reason: null })
  await expect(press(p)).rejects.toThrow('unfinished tickets')
})

test('a plan process that is killed with no end leaves a plan with a start and no end, and no live process', async () => {
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [HOLD] })
  await press(p)
  const running = await alive(p, 'the builder session to run')
  process.kill(running.plans[0]?.pid as number, 'SIGKILL')
  const gone = await p.until(async () => {
    const board = await p.board()
    return board.livePlans.length === 0 ? board : undefined
  }, 'the process to be gone')
  expect(gone.plans[0]?.endedAt).toBeUndefined()
  expect(gone.plans[0]?.pid).not.toBeNull()
  expect(gone.liveRuns).toEqual([])
})

test('a place whose own checks drop every ticket ends the plan as failed with the check output', async () => {
  const p = await open({ tickets: { '01-one.md': 'title: Broken\n' }, targets: GREEN, replies: [HOLD] })
  await press(p)
  const failed = await p.until(async () => {
    const board = await p.board()
    return board.plans[0]?.endedAt ? board : undefined
  }, 'the failed end')
  expect(failed.plans[0]).toMatchObject({ result: 'failed', pid: null })
  expect(failed.plans[0]?.reason).toContain('01-one.md')
  expect(failed.tickets).toEqual([])
  expect(failed.runs).toEqual([])
})

test('Build is grey and names the open card that blocks it, and a card that is not decided has no control', async () => {
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [HOLD] })
  const at = '2026-01-01T00:00:00Z'
  const node = {
    type: 'map:node-added',
    at,
    actor: 't',
    id: 'open-one',
    kind: 'card',
    title: 'open-one',
    why: '',
    body: '',
    status: 'open',
    who: null,
    parent: 'app',
    whyNot: '',
    url: '',
    finding: '',
    noBasis: '',
    unchallenged: '',
    obligation: '',
  }
  await createFileStore(mapPaths(p.dir).log).append([node, { type: 'map:accepted', at, actor: 't', id: 'open-one' }] as never)
  const grey = await call(p.url, 'plan.offer', { subtree: 'app' })
  expect(grey).toMatchObject({ action: 'build', cards: ['open-one'], reason: 'Blocked by an open card: #open-one' })
  await expect(press(p)).rejects.toThrow('Blocked by an open card: #open-one')
  await expect(call(p.url, 'plan.offer', { subtree: 'open-one' })).rejects.toThrow('is not a decided card')
  expect((await p.board()).plans).toEqual([])
})

test('Build is grey and names the missing ticket folder', async () => {
  const p = await open({ tickets: {}, targets: GREEN, replies: [HOLD] })
  expect(await call(p.url, 'plan.offer', { subtree: 'app' })).toMatchObject({
    cards: [],
    reason: 'No ticket folder for #app: place its tickets first',
  })
  await expect(press(p)).rejects.toThrow('No ticket folder for #app')
})

test('a plan card has a detail: the digest of its run once the run ended', async () => {
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [reply({ 'one.txt': '1\n' })] })
  await press(p)
  const ended = await p.until(
    async () => {
      const board = await p.board()
      return board.plans[0]?.result === 'ok' ? board : undefined
    },
    'the plan to end ok',
    60000,
  )
  expect(ended.plans[0]).toMatchObject({ result: 'ok', reason: 'the run ended and G2 is open' })
  expect(ended.runs[0]).toMatchObject({ gate: 'open', plan: 'plan-app' })
  expect(ended.tickets[0]).toMatchObject({ column: 'done', plan: 'plan-app' })
  const detail = await call(p.url, 'plan.detail', { id: 'plan-app' })
  expect(detail.digest).toContain('app/01 One')
  expect(detail.finalLog).toEqual([])
  await expect(call(p.url, 'plan.detail', { id: 'plan-none' })).rejects.toThrow('no plan plan-none')
  // The tickets are all done: the control is Build again.
  expect(await call(p.url, 'plan.offer', { subtree: 'app' })).toMatchObject({ action: 'build', blockedBy: null, planning: null })
})

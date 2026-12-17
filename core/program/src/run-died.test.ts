import { afterEach, expect, test } from 'bun:test'
import { readRecords } from '@werk/fake-agent'
import { reply, runProject, ticketText } from './run-testkit.ts'

type Project = Awaited<ReturnType<typeof runProject>>
const projects: Project[] = []
afterEach(async () => {
  for (const p of projects.splice(0)) await p.cleanup()
})

test('killing the process of a build makes the server record died and start a fresh pass of the same build from the branch', async () => {
  const p = await runProject({
    tickets: { '01-one.md': ticketText('One') },
    targets: { test: 'true' },
    // The first pass hangs in its builder until its process is killed; the fresh pass finishes the ticket.
    replies: [[{ wait: 4000 }], reply({ 'one.txt': '1\n' })],
  })
  projects.push(p)
  expect((await p.run(['run', 'app'])).code).toBe(0)

  const live = await p.until(async () => (await p.board()).tickets.find((t) => t.id === 'app/01' && t.session), 'the builder session')
  const session = live.session as { pid: number }
  // The session is on the board a moment before its agent starts. The kill waits for the launch, so the first reply is the one that hangs.
  await p.until(async () => readRecords(p.scriptPath).some((r) => r.kind === 'launch' && r.role === 'builder'), 'the builder launch')
  process.kill(session.pid, 'SIGKILL')

  // The server writes the end with died, and a fresh worker builds the ticket again as the same build.
  const done = await p.until(async () => {
    const ticket = (await p.board()).tickets.find((t) => t.id === 'app/01')
    return ticket?.column === 'done' && ticket
  }, 'the ticket to merge after the death')
  expect(done).toMatchObject({ builds: 1, passes: 2, spent: 0 })
  expect(done.free).toBe(1)
  expect(done.died).toBeUndefined()
  const board = await p.board()
  const run = board.runs.find((r) => r.id === 'app.r1')
  expect(run?.pid === null || run?.pid !== session.pid).toBe(true)
  expect(p.target.git('log', '--format=%s', 'main')).toContain('werk: merge app/01')
})

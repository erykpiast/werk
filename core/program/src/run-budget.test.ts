import { afterEach, expect, test } from 'bun:test'
import { reply, runProject, ticketText } from './run-testkit.ts'

type Project = Awaited<ReturnType<typeof runProject>>
const projects: Project[] = []
afterEach(async () => {
  for (const p of projects.splice(0)) await p.cleanup()
})
const open = async (options: Parameters<typeof runProject>[0]) => {
  const p = await runProject(options)
  projects.push(p)
  return p
}

test('a ticket whose builds cost more than the stop line ends with money ceiling and parks, and the digest counts it over the flag line', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: { test: 'test -f good.txt' },
    replies: [reply({ 'bad.txt': '1\n' }, 40), reply({ 'bad.txt': '2\n' }, 40), reply({ 'good.txt': 'y\n' })],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.code).toBe(0)
  const [ticket] = (await p.board()).tickets
  expect(ticket).toMatchObject({ column: 'blocked', passes: 2, cost: 80, overBudget: { total: 40, line: 20 } })
  expect(ticket?.reason).toContain('money ceiling')
  expect(ran.out).toContain('## Parked tickets\n- app/01 One: stuck: money ceiling')
  expect(ran.out).toContain('tickets over the money flag line: 1, 0 of them went green')
})

test('a ticket past the flag line is flagged once and keeps building until it merges', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: { test: 'test -f good.txt' },
    replies: [reply({ 'bad.txt': '1\n' }, 25), reply({ 'good.txt': 'y\n' }, 1)],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.code).toBe(0)
  const [ticket] = (await p.board()).tickets
  expect(ticket).toMatchObject({ column: 'done', passes: 2, overBudget: { total: 25, line: 20 } })
  expect(ran.out).toContain('tickets over the money flag line: 1, 1 of them went green')
})

test('a run past its budget starts no new build, and its digest names the budget and lists the ticket it did not build', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One'), '02-two.md': ticketText('Two', '1') },
    targets: { test: 'true' },
    replies: [reply({ 'one.txt': '1\n' }, 5), reply({ 'two.txt': '2\n' }, 5)],
  })
  const ran = await p.run(['run', 'app', '--budget', '1', '--wait'])
  expect(ran.code).toBe(0)
  const board = await p.board()
  expect(board.tickets.map((t) => [t.id, t.column, t.builds])).toEqual([
    ['app/01', 'done', 1],
    ['app/02', 'ready', 0],
  ])
  expect(board.runs[0]).toMatchObject({ budget: 1, cost: 5, budgetSpent: 5 })
  expect(ran.out).toContain('## Run budget\n- The run budget of $1.00 was spent ($5.00)')
  expect(ran.out).toContain('## Tickets not built\n- app/02 Two: ready')
})

test('a run with no budget builds every ticket, and a budget that is not dollars above zero is refused', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: { test: 'true' },
    replies: [reply({ 'one.txt': '1\n' }, 5)],
  })
  const bad = await p.run(['run', 'app', '--budget', 'lots'])
  expect(bad.code).not.toBe(0)
  expect(bad.err).toContain('not a budget in dollars')
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.code).toBe(0)
  expect(ran.out).not.toContain('Run budget')
  expect((await p.board()).tickets[0]?.column).toBe('done')
})

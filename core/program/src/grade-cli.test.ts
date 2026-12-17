import { afterEach, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readRecords } from '@werk/fake-agent'
import { planPaths } from './mapfolder.ts'
import { call } from './wire-client.ts'
import { grade, PASS_ALL, reply, result, runProject, say, ticketText, verdict } from './run-testkit.ts'

type Project = Awaited<ReturnType<typeof runProject>>
const projects: Project[] = []
afterEach(async () => {
  for (const p of projects.splice(0)) await p.cleanup()
})
const open = async (options: Pick<Parameters<typeof runProject>[0], 'replies' | 'graders'>) => {
  const p = await runProject({ tickets: { '01-one.md': ticketText('One') }, targets: { test: 'true' }, ...options })
  projects.push(p)
  return p
}
const prompts = (p: Project, role: string) =>
  readRecords(p.scriptPath)
    .filter((r) => r.kind === 'message' && r.role === role)
    .map((r) => r.text ?? '')

test('a grade that fails one criterion fails the pass, and the next builder pass receives the gap', async () => {
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' })],
    graders: [
      grade(verdict('criterion-1', 2, { gap: 'a.txt is empty, see a.txt line 1' }), verdict('card:app', 5), verdict('scope', 5)),
      grade(...PASS_ALL),
    ],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.code).toBe(0)
  const builder = prompts(p, 'builder')
  expect(builder).toHaveLength(2)
  expect(builder[1]).toContain('the grader failed:')
  expect(builder[1]).toContain('- criterion-1 (One works.): score 2. Gap: a.txt is empty, see a.txt line 1')
  const ticket = (await p.board()).tickets[0]
  expect(ticket).toMatchObject({ column: 'done', passes: 2, spent: 1 })
  const pipeline = await call(p.url, 'pipeline.read', {})
  expect(pipeline.steps.filter((s) => s.kind === 'pass').map((s) => [s.result, s.gate])).toEqual([
    ['red', 'grader'],
    ['green', undefined],
  ])
  // The grade is kept with the ticket.
  expect(ticket?.lastGrade).toMatchObject({ pass: 2, missing: [] })
})

test('a grader session carries only the read tool list, runs with no permission to ask, and a call off the list is refused', async () => {
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' })],
    // The await step holds the grade until the answer reached the agent, so the record is written before the run ends.
    graders: [[{ ask: { id: 'w1', tool: 'Edit', input: { file_path: 'a.txt' } } }, { await: 'w1' }, say(PASS_ALL.join('\n')), result(0.1)]],
  })
  await p.run(['run', 'app', '--wait'])
  const records = readRecords(p.scriptPath)
  const launch = records.find((r) => r.kind === 'launch' && r.role === 'grader')
  const args = launch?.args ?? []
  expect(args[args.indexOf('--allowedTools') + 1]).toBe('Read,Grep,Glob,Bash(git diff:*),Bash(git log:*),Bash(git show:*)')
  expect(args[args.indexOf('--permission-mode') + 1]).toBe('dontAsk')
  expect(records.filter((r) => r.kind === 'launch' && r.role === 'builder')[0]?.args).not.toContain('dontAsk')
  expect(records.find((r) => r.kind === 'answer' && r.role === 'grader')).toMatchObject({ ask: 'w1', allow: false })
  expect(prompts(p, 'grader')[0]).toContain('Build One.')
  expect(prompts(p, 'grader')[0]).toContain('+1')
})

test('a later grade that scores a passed line low without a regression flag does not fail the pass', async () => {
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' })],
    graders: [
      grade(verdict('criterion-1', 2), verdict('card:app', 5), verdict('scope', 5)),
      grade(verdict('criterion-1', 5), verdict('card:app', 5), verdict('scope', 1)),
    ],
  })
  // Pass 1 fails criterion-1 and passes the scope. Pass 2 scores the scope low with no flag: it does not fail. The pass is green.
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.code).toBe(0)
  const ticket = (await p.board()).tickets[0]
  expect(ticket).toMatchObject({ column: 'done', passes: 2, spent: 1 })
  const second = prompts(p, 'grader')[1] ?? ''
  expect(second).toContain('The earlier grade')
  expect(second).toContain('- criterion-1: score 2, gap: a gap')
  expect(second).toContain('- scope: score 5')
  expect(ticket?.lastGrade?.lines.find((l) => l.item === 'scope')).toMatchObject({ score: 1, passed: true, regression: false })
})

test('a later grade that flags a regression on a passed line fails the pass', async () => {
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' }), reply({ 'c.txt': '3\n' })],
    graders: [
      grade(verdict('criterion-1', 2), verdict('card:app', 5), verdict('scope', 5)),
      grade(verdict('criterion-1', 5), verdict('card:app', 5), verdict('scope', 1, { gap: 'scope broke', regression: true })),
      grade(...PASS_ALL),
    ],
  })
  await p.run(['run', 'app', '--wait'])
  expect(prompts(p, 'builder')[2]).toContain('- scope: score 1, a regression. Gap: scope broke')
  expect((await p.board()).tickets[0]).toMatchObject({ column: 'done', passes: 3, spent: 2 })
})

test('a reply that is missing one verdict triggers one re-ask for that item only, and an item still missing is left out and kept on the record', async () => {
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' })],
    graders: [grade(verdict('criterion-1', 5), verdict('card:app', 5)), grade('no verdict in this one')],
  })
  await p.run(['run', 'app', '--wait'])
  const asked = prompts(p, 'grader')
  expect(asked).toHaveLength(2)
  const items = (text: string) => text.slice(text.indexOf('## Items to judge'), text.indexOf('## How to answer'))
  expect(items(asked[0] ?? '')).toContain('- criterion-1:')
  expect(items(asked[1] ?? '')).toContain('- scope:')
  expect(items(asked[1] ?? '')).not.toContain('- criterion-1:')
  expect(items(asked[1] ?? '')).not.toContain('- card:app:')
  const ticket = (await p.board()).tickets[0]
  expect(ticket).toMatchObject({ column: 'done', passes: 1, spent: 0 })
  expect(ticket?.lastGrade?.missing).toEqual(['scope'])
})

test('a verdict that the re-ask gives joins the grade and fails the pass', async () => {
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' })],
    graders: [
      grade(verdict('criterion-1', 5), verdict('card:app', 5)),
      grade(verdict('scope', 1, { gap: 'extra feature in a.txt' })),
      grade(...PASS_ALL),
    ],
  })
  await p.run(['run', 'app', '--wait'])
  expect(prompts(p, 'builder')[1]).toContain('- scope: score 1. Gap: extra feature in a.txt')
  expect((await p.board()).tickets[0]).toMatchObject({ column: 'done', passes: 2, spent: 1 })
})

test('an answer with no readable verdict is a judge defect: the pass is red, costs the ticket nothing and is not re-asked', async () => {
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' })],
    graders: [grade('I cannot decide.'), grade(...PASS_ALL)],
  })
  await p.run(['run', 'app', '--wait'])
  expect(prompts(p, 'grader')).toHaveLength(2)
  expect(prompts(p, 'builder')[1]).toContain('it gave no verdict that can be read')
  expect((await p.board()).tickets[0]).toMatchObject({ column: 'done', passes: 2, spent: 0, free: 1 })
})

test("a rebuild's first grade receives the ticket's last grade", async () => {
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' }), [{ wait: 60000 }, result()], reply({ 'c.txt': '3\n' })],
    graders: [grade(verdict('criterion-1', 2, { gap: 'a.txt does not do it' }), verdict('card:app', 5), verdict('scope', 5)), grade(...PASS_ALL)],
  })
  expect((await p.run(['run', 'app'])).code).toBe(0)
  await p.until(async () => (await p.board()).pulsing.includes('app/01') && prompts(p, 'builder').length === 2, 'the second pass of the first build')
  expect((await p.run(['run', 'app', '--stop'])).code).toBe(0)
  expect((await p.board()).tickets[0]?.lastGrade?.lines[0]).toMatchObject({ item: 'criterion-1', passed: false })
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  const asked = prompts(p, 'grader')
  expect(asked).toHaveLength(2)
  expect(asked[1]).toContain('The earlier grade')
  expect(asked[1]).toContain('- criterion-1: score 2, gap: a.txt does not do it')
  expect((await p.board()).tickets[0]).toMatchObject({ column: 'done', builds: 2 })
})

// Each pass leaves other code, so no pass repeats an earlier one. The card line stays low from the first grade, so it still fails at the last pass.
const lowCard = (extra: { gap?: string; decision?: boolean } = {}) => verdict('card:app', 2, extra)
const failing = (n: number) => grade(verdict('criterion-1', 2), lowCard(), verdict('scope', 5), `${n}`)
const passes = (n: number) => Array.from({ length: n }, (_, i) => reply({ [`f${i + 1}.txt`]: `${i + 1}\n` }))

test('at the last counted pass a grade with only small gaps lets the ticket merge, and a follow-up that waits on it quotes each gap with the bare file name', async () => {
  const p = await open({
    replies: passes(6),
    graders: [
      failing(1),
      failing(2),
      failing(3),
      failing(4),
      grade(verdict('criterion-1', 5), lowCard({ gap: 'The diff differs in core/x/y.ts:12, see `core/z/w.ts`.' }), verdict('scope', 5)),
      grade(...PASS_ALL),
    ],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.code).toBe(0)
  const board = await p.board()
  expect(board.tickets.map((t) => [t.id, t.column, t.blockedBy])).toEqual([
    ['app/01', 'done', []],
    ['app/02', 'done', ['app/01']],
  ])
  expect(board.tickets[0]).toMatchObject({ passes: 5, spent: 4 })
  const file = readdirSync(planPaths(p.dir, 'app').tickets).find((name) => name.startsWith('02-'))
  const text = readFileSync(join(planPaths(p.dir, 'app').tickets, file ?? ''), 'utf8')
  expect(text).toContain('cites: app')
  expect(text).toContain('blocked_by: 1')
  expect(text).toMatch(/- #app: The diff differs in y(\.ts)?, see `w(\.ts)?`\./)
  expect(text).not.toContain('core/')
})

test('before the last counted pass the same grade fails the pass and files no follow-up', async () => {
  const p = await open({
    replies: passes(2),
    graders: [grade(verdict('criterion-1', 5), lowCard({ gap: 'small' }), verdict('scope', 5)), grade(...PASS_ALL)],
  })
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  expect(prompts(p, 'builder')[1]).toContain('- card:app (')
  const board = await p.board()
  expect(board.tickets.map((t) => [t.id, t.column])).toEqual([['app/01', 'done']])
  expect(board.tickets[0]).toMatchObject({ passes: 2, spent: 1 })
})

test('at the last counted pass a grade with an unmet criterion, or a gap that needs a decision, does not merge and files no follow-up', async () => {
  for (const last of [
    grade(verdict('criterion-1', 2), lowCard(), verdict('scope', 5)),
    grade(verdict('criterion-1', 5), lowCard({ decision: true }), verdict('scope', 5)),
  ]) {
    const p = await open({ replies: passes(5), graders: [failing(1), failing(2), failing(3), failing(4), last] })
    expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
    const board = await p.board()
    expect(board.tickets.map((t) => [t.id, t.column])).toEqual([['app/01', 'blocked']])
    expect(p.target.git('log', '--format=%s', 'main')).not.toContain('app/01')
  }
})

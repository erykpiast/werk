import { afterEach, expect, test } from 'bun:test'
import { readRecords } from '@werk/fake-agent'
import { grade, PASS_ALL, reply, result, runProject, say, ticketText, verdict } from './run-testkit.ts'

type Project = Awaited<ReturnType<typeof runProject>>
const projects: Project[] = []
afterEach(async () => {
  for (const p of projects.splice(0)) await p.cleanup()
})
const open = async (options: Pick<Parameters<typeof runProject>[0], 'replies' | 'graders' | 'arbiters'>) => {
  const p = await runProject({ tickets: { '01-one.md': ticketText('One') }, targets: { test: 'true' }, ...options })
  projects.push(p)
  return p
}
const prompts = (p: Project, role: string) =>
  readRecords(p.scriptPath)
    .filter((r) => r.kind === 'message' && r.role === role)
    .map((r) => r.text ?? '')

/** A builder's call that names the cause of the last failure. It names the real map, because a builder's own `werk` works on a scratch map. */
const cause = (flags: string) => ({ run: `WERK_REAL_MAP=1 werk ticket cause app/01 ${flags}` })
const named = (flags: string, file: string, content = '1\n') => [cause(flags), ...reply({ [file]: content })]

const decisionLine = JSON.stringify({
  item: 'card:app',
  question: 'Sort the list by what?',
  options: [
    { label: 'By name', why: 'recommended by the grader' },
    { label: 'By date', why: 'a person must set the date' },
  ],
  chosen: 'By name',
  rule: 'The list is sorted by name.',
  why: 'The grader recommends it and no card forbids it.',
  review: 'A person wants the newest first',
  card: 'app',
  basis: [],
})
const blockedLine = JSON.stringify({
  item: 'card:app',
  blocked: true,
  question: 'Which account pays for the mail?',
  why: 'the account does not exist',
  options: ['The team account', 'A new account'],
})
const needsDecision = (gap: string) => grade(verdict('criterion-1', 5), verdict('card:app', 2, { gap, decision: true }), verdict('scope', 5))
const failOne = (gap = 'it is not met') => grade(verdict('criterion-1', 2, { gap }), verdict('card:app', 5), verdict('scope', 5))

test('a gap that needs a decision starts the arbiter before the next pass, its pick is a decision of the run, the pass costs nothing and the next pass builds on it', async () => {
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' })],
    graders: [needsDecision('The sort order is open: by name (recommended) or by date.'), grade(...PASS_ALL)],
    arbiters: [[say(decisionLine), result(0.1)]],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.err).toBe('')
  const arbiter = prompts(p, 'arbiter')
  expect(arbiter).toHaveLength(1)
  expect(arbiter[0]).toContain('The sort order is open: by name (recommended) or by date.')
  expect(arbiter[0]).toContain('Build One.')
  const launch = readRecords(p.scriptPath).find((r) => r.kind === 'launch' && r.role === 'arbiter')
  const args = launch?.args ?? []
  expect(args[args.indexOf('--allowedTools') + 1]).toBe('Read,Grep,Glob,Bash(git diff:*),Bash(git log:*),Bash(git show:*)')
  expect(args[args.indexOf('--permission-mode') + 1]).toBe('dontAsk')

  const board = await p.board()
  expect(board.decisions).toHaveLength(1)
  expect(board.decisions[0]).toMatchObject({ ticket: 'app/01', rule: 'The list is sorted by name.', card: 'app', chosen: 0 })
  // The pass that the arbiter answered costs the ticket nothing, and the build goes on from the decision.
  expect(board.tickets[0]).toMatchObject({ column: 'done', passes: 2, spent: 0, free: 1 })
  const builder = prompts(p, 'builder')
  expect(builder[1]).toContain('The arbiter ruled before this pass')
  expect(builder[1]).toContain('- card:app: The list is sorted by name. The arbiter recorded this as a decision of the run. Build on it.')
  expect(builder[1]).toContain('- app/01 d1: The list is sorted by name.')
  expect(prompts(p, 'grader')[1]).toContain('- app/01 d1: The list is sorted by name.')
  expect(ran.out).toContain('arbiter: 1 starts (gap 1, dispute 0)')
  expect(ran.out).toContain('## Cards the run proposed\n- #app-01-d1: The list is sorted by name.')
})

test('an arbiter that cannot rank the options ends the build on the question, the run parks the ticket, and the digest puts the question first', async () => {
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' })],
    graders: [needsDecision('Who pays: the team account or a new account?')],
    arbiters: [[say(blockedLine), result(0.1)]],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.err).toBe('')
  const ticket = (await p.board()).tickets[0]
  expect(ticket).toMatchObject({ column: 'blocked', question: 'Which account pays for the mail?', blocks: 1, spent: 0 })
  expect(ticket?.reason).toBe('stuck: a person must answer: Which account pays for the mail?')
  expect((await p.board()).decisions).toEqual([])
  expect(ran.out.indexOf('## Questions only a person can answer\n- app/01 One: Which account pays for the mail?')).toBe(ran.out.indexOf('\n## ') + 1)
  expect(ran.out).toContain('## Parked tickets')
  expect(ran.out).toContain('arbiter: 1 starts (gap 1, dispute 0)')
})

test('an arbiter that gives no readable answer twice leaves the question to the next pass, which is a decision pass, and the pass is free', async () => {
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' })],
    graders: [needsDecision('Which sort order?'), grade(...PASS_ALL)],
    arbiters: [
      [say('I will think about it.'), result(0.1)],
      [say('Still thinking.'), result(0.1)],
    ],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.err).toBe('')
  const arbiter = prompts(p, 'arbiter')
  expect(arbiter).toHaveLength(2)
  expect(arbiter[1]).toContain('Your first answer left some questions')
  const builder = prompts(p, 'builder')
  expect(builder[1]).toContain('## This pass is a decision pass')
  expect(builder[1]).toContain('The question that no cited card answers is: Which sort order?')
  expect((await p.board()).tickets[0]).toMatchObject({ column: 'done', spent: 0 })
  expect(ran.out).toContain('arbiter: 1 starts (gap 1, dispute 0)')
})

test('a false finding that the grader holds again goes to the arbiter once, and a waived line fails the ticket no more', async () => {
  const p = await open({
    replies: [
      reply({ 'a.txt': '1\n' }),
      named('--cause false-finding --reason "the empty-list test exists" --line "criterion-1 — the test is in the export tests"', 'b.txt'),
    ],
    graders: [failOne('No test for an empty list'), failOne('No test for an empty list'), grade(...PASS_ALL)],
    arbiters: [[say('{"item": "criterion-1", "ruling": "waived", "reason": "The test is in the export tests."}'), result(0.1)]],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.err).toBe('')
  const arbiter = prompts(p, 'arbiter')
  expect(arbiter).toHaveLength(1)
  expect(arbiter[0]).toContain('grader finding: No test for an empty list')
  expect(arbiter[0]).toContain('builder reason: the test is in the export tests')
  const ticket = (await p.board()).tickets[0]
  expect(ticket).toMatchObject({
    column: 'done',
    passes: 2,
    spent: 1,
    waived: ['criterion-1'],
    rulings: [{ item: 'criterion-1', ruling: 'waived', reason: 'The test is in the export tests.' }],
    named: { cause: 'false-finding', lines: [{ item: 'criterion-1', reason: 'the test is in the export tests' }] },
  })
  // The ruling is on the board and in the digest, and it is no card.
  expect((await p.board()).decisions).toEqual([])
  expect(ran.out).toContain('## Rulings on disputed grader findings\n- app/01 criterion-1: waived. The test is in the export tests.')
  expect(ran.out).toContain('arbiter: 1 starts (gap 0, dispute 1)')
  expect(ran.out).not.toContain('Cards the run proposed')
})

test('an upheld line stays and the next pass is told, and a dispute of the same line is settled once', async () => {
  const dispute = '--cause false-finding --reason "the finding is wrong" --line "criterion-1 — it is met"'
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' }), named(dispute, 'b.txt'), named(dispute, 'c.txt'), reply({ 'd.txt': '4\n' })],
    graders: [failOne(), failOne(), failOne(), grade(...PASS_ALL)],
    arbiters: [[say('{"item": "criterion-1", "ruling": "upheld", "reason": "The criterion is not met."}'), result(0.1)]],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.err).toBe('')
  expect(prompts(p, 'arbiter')).toHaveLength(1)
  expect(prompts(p, 'builder')[2]).toContain('- criterion-1: the arbiter upheld this finding: The criterion is not met. It stays: close it.')
  const ticket = (await p.board()).tickets[0]
  expect(ticket).toMatchObject({ column: 'done', passes: 4, spent: 3, waived: [] })
  expect(ticket?.rulings).toHaveLength(1)
  expect(ran.out).toContain('arbiter: 1 starts (gap 0, dispute 1)')
})

test('a line that the record does not name is not in dispute, and a record with no failed line of the grade is refused', async () => {
  const p = await open({
    replies: [
      reply({ 'a.txt': '1\n' }),
      named('--cause false-finding --reason "r" --line "scope — it is in scope"', 'b.txt'),
      reply({ 'c.txt': '3\n' }),
    ],
    graders: [failOne(), failOne(), grade(...PASS_ALL)],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.err).toBe('')
  // The refused call left the cause unnamed, so nothing starts the arbiter.
  const refusedCall = readRecords(p.scriptPath).find((r) => r.kind === 'run')
  expect(refusedCall?.code).toBe(1)
  expect(refusedCall?.text).toContain('scope is not a failed line of the last grade')
  expect(prompts(p, 'arbiter')).toHaveLength(0)
  expect((await p.board()).tickets[0]?.named).toBeUndefined()
  expect(ran.out).toContain('arbiter: 0 starts (gap 0, dispute 0)')
})

test('a cause record of check infrastructure or flaky is refused, and the builder is told which causes it may name', async () => {
  const p = await open({
    replies: [
      reply({ 'a.txt': '1\n' }),
      [
        cause('--cause check-infrastructure --reason "the check crashed"'),
        cause('--cause flaky --reason "it passes again"'),
        ...reply({ 'b.txt': '2\n' }),
      ],
    ],
    graders: [failOne(), grade(...PASS_ALL)],
  })
  await p.run(['run', 'app', '--wait'])
  const calls = readRecords(p.scriptPath).filter((r) => r.kind === 'run')
  expect(calls.map((c) => c.code)).toEqual([1, 1])
  expect(calls[0]?.text).toContain('never names check-infrastructure')
  expect(calls[1]?.text).toContain('never names flaky')
  expect(calls[0]?.text).toContain('builder-error, test-is-wrong, spec-gap, false-finding, conflict')
  expect((await p.board()).tickets[0]?.named).toBeUndefined()
})

test('a recorded spec gap makes the next pass a decision pass with the question, and a pass with no record keeps its cause and starts none', async () => {
  const gap = '--cause spec-gap --reason "no cited card gives a count" --question "How many times does a payment retry?"'
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' }), named(gap, 'b.txt'), reply({ 'c.txt': '3\n' })],
    graders: [failOne(), failOne(), grade(...PASS_ALL)],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.err).toBe('')
  const builder = prompts(p, 'builder')
  expect(builder[0]).not.toContain('Name the cause')
  // The pass after a failure may name its cause, and no record makes no decision pass.
  expect(builder[1]).toContain('## Name the cause of the last failure')
  expect(builder[1]).not.toContain('decision pass')
  expect(builder[2]).toContain('## This pass is a decision pass')
  expect(builder[2]).toContain('How many times does a payment retry?')
  expect((await p.board()).tickets[0]).toMatchObject({ column: 'done', passes: 3, spent: 2 })
  expect(prompts(p, 'arbiter')).toHaveLength(0)
})

test('findings in one area in two passes in a row make the next pass a decision pass with no question', async () => {
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' }), reply({ 'c.txt': '3\n' })],
    graders: [failOne('first'), failOne('second'), grade(...PASS_ALL)],
  })
  await p.run(['run', 'app', '--wait'])
  const builder = prompts(p, 'builder')
  expect(builder[1]).not.toContain('decision pass')
  expect(builder[2]).toContain('## This pass is a decision pass')
  expect(builder[2]).toContain('failed in the same area again')
})

test('the grader line on the obligation record is advice for the digest, and it fails no pass', async () => {
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' })],
    graders: [grade(...PASS_ALL, verdict('record', 2, { gap: 'The file format of the export is chosen and no card gives it.' }))],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.err).toBe('')
  expect(prompts(p, 'grader')[0]).toContain('## The obligation record')
  const ticket = (await p.board()).tickets[0]
  expect(ticket).toMatchObject({
    column: 'done',
    passes: 1,
    spent: 0,
    advice: [{ pass: 1, gap: 'The file format of the export is chosen and no card gives it.' }],
  })
  expect(ran.out).toContain(
    '## Choices that no card or decision gives (advice)\n- app/01 pass 1: The file format of the export is chosen and no card gives it.',
  )
})

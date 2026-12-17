import { afterEach, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { REPEAT_WARNING } from '@werk/build'
import { readRecords, type Step } from '@werk/fake-agent'
import { writeConnection } from './connection.ts'
import { mapPaths } from './mapfolder.ts'
import { edit, reply, result, runProject, ticketText } from './run-testkit.ts'
import { call } from './wire-client.ts'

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
const GREEN = { test: 'true' }
/** A ticket text with the modules it touches named, since tickets with distinct touches build at once and their scripted launches would interleave. */
const touching = (title: string, touches: string, blockedBy = '') => ticketText(title, blockedBy).replace(/touches: .*/, `touches: ${touches}`)

test('a run over two tickets, the second blocked by the first, merges both onto the main line in order, and ends with a digest and an open G2', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One'), '02-two.md': ticketText('Two', '1') },
    targets: GREEN,
    replies: [reply({ 'one.txt': '1\n' }), reply({ 'two.txt': '2\n' }, 0.5)],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.err).toBe('')
  expect(ran.code).toBe(0)
  expect(ran.out).toContain('run app.r1 started over #app')
  expect(ran.out).toContain('## Merged tickets\n- app/01 One: 1 pass, $0.25\n- app/02 Two: 1 pass, $0.50')

  // The main line holds both merges, in order, and its checkout followed by fast-forward.
  const subjects = p.target.git('log', '--first-parent', '--format=%s', 'main').split('\n')
  expect(subjects.slice(0, 2)).toEqual(['werk: merge app/02', 'werk: merge app/01'])
  expect(readFileSync(`${p.target.dir}/one.txt`, 'utf8')).toBe('1\n')
  expect(readFileSync(`${p.target.dir}/two.txt`, 'utf8')).toBe('2\n')
  expect(p.target.git('status', '--porcelain')).toBe('')

  const board = await p.board()
  expect(board.tickets.map((t) => [t.id, t.column])).toEqual([
    ['app/01', 'done'],
    ['app/02', 'done'],
  ])
  expect(board.pulsing).toEqual([])
  const run = board.runs[0]
  expect(run).toMatchObject({ id: 'app.r1', subtree: 'app', pid: null, gate: 'open' })
  expect(run?.stamp.commit).toMatch(/^[0-9a-f]{40}$/)
  expect(run?.digest).toContain('app/01 One')
})

test('G2 is passed only by the person: an agent, the person with a builder session tag, and a call with no actor are refused', async () => {
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [reply({ 'one.txt': '1\n' })] })
  await p.run(['run', 'app', '--wait'])
  const agent = await p.run(['gate', 'app.r1', 'approve'])
  expect(agent.code).toBe(1)
  expect(agent.err).toContain('only the person approves a gate')
  const session = await p.run(['gate', 'app.r1', 'approve', '--actor', 'you'], { WERK_SESSION: 'app.r1.app-01.b1.p1' })
  expect(session.code).toBe(1)
  expect(session.err).toContain('a builder session cannot approve a gate')
  expect((await p.run(['gate', 'app.r1', 'approve', '--actor', 'agent'])).code).toBe(1)
  expect((await p.run(['gate', 'app.r1', 'approve', '--actor', 'nobody'])).code).toBe(2)
  const shown = await p.run(['gate', 'app.r1'])
  expect(shown.out).toContain('G2 of run app.r1 is open')
  expect(shown.out).toContain('## Merged tickets')

  const approved = await p.run(['gate', 'app', 'approve', '--actor', 'you'])
  expect(approved.err).toBe('')
  expect(approved.out).toMatch(/G2 of run app\.r1 is approved by person:/)
  expect((await p.run(['gate', 'app.r1', 'approve', '--actor', 'you'])).err).toContain('approved already')
})

test('a pass whose check fails starts a new pass with the failure in its prompt, and a later green pass moves the ticket to merging and then done', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: { test: 'test -f good.txt || { echo "good.txt is missing"; exit 1; }' },
    replies: [reply({ 'bad.txt': 'x\n' }), reply({ 'good.txt': 'y\n' })],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.code).toBe(0)
  const prompts = readRecords(p.scriptPath).filter((r) => r.kind === 'message' && r.role === 'builder')
  expect(prompts).toHaveLength(2)
  expect(prompts[0]?.text).toContain('Nothing has been done yet.')
  expect(prompts[0]?.text).toContain('Nothing has failed yet.')
  expect(prompts[1]?.text).toContain('make test failed:')
  expect(prompts[1]?.text).toContain('good.txt is missing')
  expect(prompts[1]?.text).toContain('pass 2 of at most 5')
  const ticket = (await p.board()).tickets[0]
  expect(ticket).toMatchObject({ column: 'done', passes: 2, spent: 1, builds: 1, branch: 'werk-build/app-01' })
  expect(readFileSync(`${p.target.dir}/good.txt`, 'utf8')).toBe('y\n')
  // Every pass and check wrote to the pipeline log.
  const pipeline = await call(p.url, 'pipeline.read', {})
  expect(pipeline.steps.filter((s) => s.kind === 'pass').map((s) => [s.id, s.result])).toEqual([
    ['app-01.b1.p1', 'red'],
    ['app-01.b1.p2', 'green'],
  ])
  expect(pipeline.steps.filter((s) => s.kind === 'check').map((s) => s.result)).toContain('red')
  // Each step that a pass starts carries the number of its pass, counted within the build (#ui-board-pass-number).
  const numbered = pipeline.steps.filter((s) => s.kind !== 'build').map((s) => [s.id.match(/\.p(\d+)/)?.[1], s.pass])
  expect(numbered.length).toBeGreaterThan(4)
  for (const [inId, number] of numbered) if (inId !== undefined) expect(number).toBe(Number(inId))
  expect(pipeline.steps.find((s) => s.kind === 'check' && s.id.includes('.p2.'))?.pass).toBe(2)
  // The drawer reads the build with its tabs' steps, and the check that failed keeps its output.
  const drawer = await call(p.url, 'board.ticket', { id: 'app/01' })
  expect(drawer.builds.map((b) => [b.n, b.result])).toEqual([[1, 'green']])
  expect(drawer.builds[0]?.steps.find((s) => s.kind === 'check' && s.result === 'red')?.output).toContain('good.txt is missing')
})

test('each pass is a fresh agent with the role builder and a session tag, given the ticket, its story lines, its cited cards and its checks', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One', '', ['test', 'lint']) },
    targets: { test: 'true', lint: 'true' },
    replies: [reply({ 'one.txt': '1\n' })],
  })
  await p.run(['run', 'app', '--wait'])
  const launch = readRecords(p.scriptPath).find((r) => r.kind === 'launch' && r.role === 'builder')
  expect(launch).toBeDefined()
  const prompt = readRecords(p.scriptPath).find((r) => r.kind === 'message' && r.role === 'builder')?.text ?? ''
  expect(prompt.startsWith('/implement the ticket below.')).toBe(true)
  expect(prompt).toContain('1. As a person, I want it.')
  expect(prompt).toContain('### #app — app')
  expect(prompt).toContain('- `make test`\n- `make lint`')
})

test('a building ticket pulses only while its builder session runs, and stopping the loop moves it back to ready', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: GREEN,
    replies: [[{ wait: 60000 }, result()], reply({ 'one.txt': '1\n' })],
  })
  const started = await p.run(['run', 'app'])
  expect(started.code).toBe(0)
  const running = await p.until(async () => {
    const board = await p.board()
    return board.pulsing.includes('app/01') ? board : undefined
  }, 'the builder session to run')
  expect(running.tickets[0]).toMatchObject({ column: 'building', session: { pid: running.runs[0]?.pid } })
  expect((await p.run(['ticket', 'list'])).out).toContain('building (1)\n  app/01  One  [running]')

  // A second run on the same subtree is refused while the first is in progress.
  const second = await p.run(['run', 'app'])
  expect(second.code).toBe(1)
  expect(second.err).toContain('run app.r1 is in progress on #app')

  const stopped = await p.run(['run', 'app', '--stop'])
  expect(stopped.out).toBe('run app.r1 stopped\n')
  const after = await p.board()
  expect(after.pulsing).toEqual([])
  expect(after.tickets[0]).toMatchObject({ column: 'ready', reason: expect.stringContaining('stopped') })
  expect(after.tickets[0]?.session).toBeUndefined()
  expect(after.runs[0]).toMatchObject({ pid: null, stopped: expect.stringContaining('stopped') })

  // A start resumes the same run, and the ticket builds and merges.
  const resumed = await p.run(['run', 'app', '--wait'])
  expect(resumed.out).toContain('run app.r1 resumed over #app')
  expect(resumed.code).toBe(0)
  expect((await p.board()).tickets[0]?.column).toBe('done')
})

test('a ticket does not pulse when the process of its session is gone, though its session has no end', async () => {
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [[{ wait: 60000 }, result()]] })
  await p.run(['run', 'app'])
  const running = await p.until(async () => {
    const board = await p.board()
    return board.pulsing.length > 0 ? board : undefined
  }, 'the builder session to run')
  process.kill(running.runs[0]?.pid as number, 'SIGKILL')
  await p.until(async () => (await p.board()).pulsing.length === 0, 'the pulse to end')
  // The core settles the dead loop: the ticket goes back to ready and the run records its stop.
  const settled = await p.until(async () => {
    const board = await p.board()
    return board.tickets[0]?.column === 'ready' ? board : undefined
  }, 'the ticket to go back to ready')
  expect(settled.tickets[0]?.session).toBeUndefined()
  expect(settled.runs[0]?.pid).toBeNull()
})

test('a ticket that is red at the retry cap parks as stuck, the ticket that needs it stays blocked, and the run still ends', async () => {
  // Each pass leaves other code, so no pass repeats an earlier one.
  const bad = (n: number) => reply({ 'bad.txt': `x${n}\n` })
  const p = await open({
    tickets: { '01-one.md': touching('One', 'shared'), '02-two.md': ticketText('Two', '1'), '03-three.md': touching('Three', 'shared') },
    targets: { test: 'test -f good.txt' },
    replies: [bad(1), bad(2), bad(3), bad(4), bad(5), reply({ 'good.txt': 'y\n' })],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.code).toBe(0)
  const board = await p.board()
  expect(board.tickets.map((t) => [t.id, t.column])).toEqual([
    ['app/01', 'blocked'],
    ['app/02', 'blocked'],
    ['app/03', 'done'],
  ])
  expect(board.tickets[0]).toMatchObject({ spent: 5, passes: 5, reason: expect.stringContaining('stuck') })
  expect(board.tickets[1]?.reason).toBe('waits for app/01')
  expect(ran.out).toContain('## Tickets not built\n- app/01 One: blocked, stuck')
  expect(ran.out).toContain('- app/02 Two: blocked, waits for app/01')
})

test('an archive of a building ticket ends its build, merges nothing of it and keeps its branch, and the run goes on', async () => {
  const p = await open({
    tickets: { '01-one.md': touching('One', 'shared'), '02-two.md': touching('Two', 'shared') },
    targets: GREEN,
    replies: [[edit('one.txt', '1\n'), { wait: 60000 }, result()], reply({ 'two.txt': '2\n' })],
  })
  await p.run(['run', 'app'])
  await p.until(async () => (await p.board()).pulsing.includes('app/01'), 'the builder session to run')
  expect((await p.run(['ticket', 'archive', 'app/01', '--reason', 'not needed'])).code).toBe(0)
  const ended = await p.until(async () => {
    const board = await p.board()
    return board.runs[0]?.endedAt ? board : undefined
  }, 'the run to end')
  expect(ended.tickets.map((t) => [t.id, t.column, t.archived !== undefined])).toEqual([
    ['app/01', 'building', true],
    ['app/02', 'done', false],
  ])
  expect(ended.pulsing).toEqual([])
  expect(p.target.git('log', '--format=%s', 'main')).not.toContain('app/01')
  expect(p.target.git('branch', '--list', 'werk-build/app-01')).toContain('werk-build/app-01')
  // The pass's work was not committed.
  expect(p.target.git('log', '--format=%s', 'werk-build/app-01')).toBe('start')
})

test('a conflict with a main line that moved sends the ticket back to building, the next pass gets the conflict, and the ticket then merges', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: GREEN,
    replies: [[edit('shared.txt', 'from the ticket\n'), { wait: 1500 }, result()], reply({ 'shared.txt': 'resolved\n' })],
  })
  await p.run(['run', 'app'])
  await p.until(async () => (await p.board()).pulsing.includes('app/01'), 'the builder session to run')
  // Someone else moves the main line with a change to the same file.
  await Bun.write(`${p.target.dir}/shared.txt`, 'from the main line\n')
  p.target.git('add', '-A')
  p.target.git('commit', '-q', '-m', 'a change on the main line')
  const ended = await p.until(async () => {
    const board = await p.board()
    return board.runs[0]?.endedAt ? board : undefined
  }, 'the run to end')
  expect(ended.tickets[0]).toMatchObject({ column: 'done', passes: 2 })
  const prompts = readRecords(p.scriptPath).filter((r) => r.kind === 'message' && r.role === 'builder')
  expect(prompts[1]?.text).toContain('conflict in shared.txt')
  expect(readFileSync(`${p.target.dir}/shared.txt`, 'utf8')).toBe('resolved\n')
})

test('a red check at the merge does not stop the merge: the ticket merges and a follow-up ticket for the red check is filed and built', async () => {
  // The check is red only in the merge queue's temporary tree and only until FORBID is there, so the red shows at the merge and the follow-up turns it green.
  const p = await open({
    tickets: { '01-one.md': ticketText('One', '', ['lint']) },
    targets: { lint: 'case "$$(pwd)" in *werk-merge-*) [ -f FORBID ] || { echo "FORBID is missing"; exit 1; };; esac' },
    replies: [reply({ 'one.txt': '1\n' }), reply({ FORBID: 'good\n' })],
  })
  await p.run(['run', 'app'])
  const ended = await p.until(async () => {
    const board = await p.board()
    return board.runs[0]?.endedAt ? board : undefined
  }, 'the run to end')
  expect(ended.tickets.map((t) => [t.id, t.column])).toEqual([
    ['app/01', 'done'],
    ['app/02', 'done'],
  ])
  expect(ended.tickets[1]?.title).toContain('Make lint green after the merge of app/01')
  const subjects = p.target.git('log', '--first-parent', '--format=%s', 'main').split('\n')
  expect(subjects.slice(0, 2)).toEqual(['werk: merge app/02', 'werk: merge app/01'])
  const prompts = readRecords(p.scriptPath).filter((r) => r.kind === 'message' && r.role === 'builder')
  expect(prompts[1]?.text).toContain('The check `make lint` was red')
  expect(prompts[1]?.text).toContain('FORBID is missing')
})

test('two branches that each add a line to the same list merge with both lines and no rebuild', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One'), '02-two.md': ticketText('Two') },
    targets: GREEN,
    replies: [
      [edit('list.txt', 'a\nb\none\n'), { wait: 1500 }, result()],
      [edit('list.txt', 'a\nb\ntwo\n'), { wait: 1500 }, result()],
    ],
  })
  await Bun.write(`${p.target.dir}/list.txt`, 'a\nb\n')
  p.target.git('add', '-A')
  p.target.git('commit', '-q', '-m', 'a list')
  await p.run(['run', 'app'])
  const ended = await p.until(async () => {
    const board = await p.board()
    return board.runs[0]?.endedAt ? board : undefined
  }, 'the run to end')
  expect(ended.tickets.map((t) => [t.id, t.column, t.passes])).toEqual([
    ['app/01', 'done', 1],
    ['app/02', 'done', 1],
  ])
  expect(readFileSync(`${p.target.dir}/list.txt`, 'utf8').split('\n').sort()).toEqual(['', 'a', 'b', 'one', 'two'])
})

test('three tickets with distinct touches build at once, and a fourth that shares a module waits until the other has merged', async () => {
  const p = await open({
    tickets: {
      '01-one.md': touching('One', 'alpha'),
      '02-two.md': touching('Two', 'beta'),
      '03-three.md': touching('Three', 'gamma'),
      '04-four.md': touching('Four', 'Alpha '),
    },
    targets: GREEN,
    replies: [
      [edit('1.txt', '1\n'), { wait: 1500 }, result()],
      [edit('2.txt', '2\n'), { wait: 1500 }, result()],
      [edit('3.txt', '3\n'), { wait: 1500 }, result()],
      reply({ '4.txt': '4\n' }),
    ],
  })
  await p.run(['run', 'app'])
  const together = await p.until(async () => {
    const board = await p.board()
    return board.pulsing.length === 3 ? board : undefined
  }, 'three builds at once')
  expect(together.tickets.find((t) => t.id === 'app/04')?.column).toBe('ready')
  const ended = await p.until(async () => {
    const board = await p.board()
    return board.runs[0]?.endedAt ? board : undefined
  }, 'the run to end')
  expect(ended.tickets.map((t) => t.column)).toEqual(['done', 'done', 'done', 'done'])
  const subjects = p.target.git('log', '--first-parent', '--format=%s', 'main').split('\n')
  expect(subjects[0]).toBe('werk: merge app/04')
})

test('a run refuses with no target, with no placed ticket, and for a subtree that is not in the map', async () => {
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [] })
  expect((await p.run(['run', 'nope'])).err).toContain('no card #nope in the map')
  expect((await p.run(['run'])).code).toBe(2)
  expect((await p.run(['run', 'what'])).err).toContain('no ticket of #what is on the board')
  expect((await p.run(['gate', 'nope'])).err).toContain('no run nope on the board')
  expect((await p.run(['gate', 'app', 'bogus'])).code).toBe(2)
})

const causes = async (p: Project) =>
  (await call(p.url, 'pipeline.read', {})).steps.filter((s) => s.kind === 'pass' || s.kind === 'check').map((s) => [s.id, s.result, s.cause ?? ''])

test('a check that is red and then green on a rerun records flaky, and the pass goes on and merges', async () => {
  const marks = mkdtempSync(join(tmpdir(), 'werk-flaky-'))
  try {
    const mark = join(marks, 'ran')
    const p = await open({
      tickets: { '01-one.md': ticketText('One') },
      targets: { test: `if [ -f ${mark} ]; then exit 0; fi; touch ${mark}; echo "an unlucky run"; exit 1` },
      replies: [reply({ 'one.txt': '1\n' })],
    })
    const ran = await p.run(['run', 'app', '--wait'])
    expect(ran.code).toBe(0)
    expect((await p.board()).tickets[0]).toMatchObject({ column: 'done', passes: 1, spent: 0, free: 0 })
    expect((await causes(p)).filter(([id]) => (id as string).startsWith('app-01.b1.p1'))).toEqual([
      ['app-01.b1.p1', 'green', ''],
      ['app-01.b1.p1.check-test', 'red', 'flaky'],
      ['app-01.b1.p1.check-test.rerun', 'green', ''],
    ])
  } finally {
    rmSync(marks, { recursive: true, force: true })
  }
})

test('a red test that is also red on the base commit does not fail the pass, and the digest lists it with the main line counts', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: { test: 'echo "(fail) adds an item [1.00ms]"; exit 1' },
    replies: [reply({ 'one.txt': '1\n' })],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.code).toBe(0)
  const ticket = (await p.board()).tickets[0]
  expect(ticket).toMatchObject({ column: 'done', passes: 1, spent: 0, masked: [{ check: 'test', tests: ['adds an item'] }] })
  expect(ran.out).toContain('## Tests that merged red and were red on the base too\n- app/01 make test: adds an item')
  expect(ran.out).toContain('main line red: 1 of 1 checks (base 1 of 1, held-out 0 of 0)')
})

test('a red test that the base commit passes keeps the pass red, with the red test ids in its record', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: { test: 'if [ -f one.txt ]; then echo "(fail) adds an item"; exit 1; fi' },
    replies: [1, 2, 3, 4, 5].map((n) => reply({ 'one.txt': `${n}\n` })),
  })
  await p.run(['run', 'app', '--wait'])
  const ticket = (await p.board()).tickets[0]
  expect(ticket).toMatchObject({ column: 'blocked', spent: 5, reason: expect.stringContaining('retry cap') })
  expect(ticket?.lastRed?.ids).toEqual(['check:test', 'test:test:adds an item'])
  expect(ticket?.masked).toEqual([])
  const run = (await p.board()).runs[0]
  expect(run?.mainChecks).toEqual([{ commit: expect.any(String), check: 'test', red: false, seen: 'base' }])
})

test('red passes from an exhausted machine do not count toward the cap, and the next code failure still does', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: { test: 'test -f good.txt && exit 0; echo "fork: retry: Resource temporarily unavailable"; exit 1' },
    replies: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' }), reply({ 'good.txt': 'y\n' })],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.code).toBe(0)
  expect((await p.board()).tickets[0]).toMatchObject({ column: 'done', passes: 3, spent: 0, free: 2 })
  expect((await causes(p)).filter(([id]) => /^app-01\.b1\.p\d$/.test(id as string))).toEqual([
    ['app-01.b1.p1', 'red', 'env'],
    ['app-01.b1.p2', 'red', 'env'],
    ['app-01.b1.p3', 'green', ''],
  ])
})

test('the same code and the same red check three times in a row warns the second pass after it repeats, then stops the build with no progress', async () => {
  const same = reply({ 'bad.txt': 'x\n' })
  const p = await open({
    tickets: { '01-one.md': touching('One', 'shared'), '02-two.md': ticketText('Two', '1'), '03-three.md': touching('Three', 'shared') },
    targets: { test: 'test -f good.txt' },
    replies: [same, same, same, same, reply({ 'good.txt': 'y\n' })],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.code).toBe(0)
  const prompts = readRecords(p.scriptPath).filter((r) => r.kind === 'message' && r.role === 'builder')
  expect(prompts[1]?.text).not.toContain(REPEAT_WARNING)
  expect(prompts[2]?.text).toContain(REPEAT_WARNING)
  const board = await p.board()
  expect(board.tickets.map((t) => [t.id, t.column])).toEqual([
    ['app/01', 'blocked'],
    ['app/02', 'blocked'],
    ['app/03', 'done'],
  ])
  expect(board.tickets[0]).toMatchObject({ passes: 3, spent: 3, repeat: 2, reason: expect.stringContaining('no progress') })
  expect(ran.out).toContain('## Parked tickets\n- app/01 One: stuck: no progress')
  expect(ran.out).toContain('waiting on it: app/02')
})

/** The error that a builder session ends on when the connection to the model provider is lost. */
const lostConnection = (): Step[] => [
  {
    event: {
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      result: 'API Error: Connection error. (ECONNRESET)',
      total_cost_usd: 0,
    },
  },
]
const launches = (p: Project, role: string) => readRecords(p.scriptPath).filter((r) => r.kind === 'message' && r.role === role)

test('a connection error while the status says down records an offline free pass, and the next session waits until the status says up, then starts fresh', async () => {
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [] })
  // The probe finds the provider down while the first session runs: the session writes the status down, then ends on the lost connection.
  const down = `printf '{"state":"down","at":%s}' "$(($(date +%s) * 1000))" > ${mapPaths(p.dir).connection}`
  p.play([[{ run: down }, ...lostConnection()], reply({ 'one.txt': '1\n' })])
  writeConnection(p.dir, 'up')
  const ran = p.run(['run', 'app', '--wait'])
  await p.until(async () => ((await p.board()).tickets[0]?.passes ?? 0) >= 1, 'the first pass')
  expect((await p.board()).tickets[0]).toMatchObject({ column: 'building', passes: 1, spent: 0, free: 0 })
  expect((await causes(p)).filter(([id]) => id === 'app-01.b1.p1')).toEqual([['app-01.b1.p1', 'red', 'offline']])
  // The second session waits for the status: no builder starts while it says down.
  await Bun.sleep(1200)
  expect(launches(p, 'builder')).toHaveLength(1)
  writeConnection(p.dir, 'up')
  expect((await ran).code).toBe(0)
  expect(launches(p, 'builder')).toHaveLength(2)
  expect((await p.board()).tickets[0]).toMatchObject({ column: 'done', passes: 2, spent: 0, free: 0 })
})

test('the same error while the status says up, or with no status, is classed by the other facts and not as offline', async () => {
  for (const status of ['up', undefined] as const) {
    const p = await open({
      tickets: { '01-one.md': ticketText('One') },
      targets: GREEN,
      replies: [lostConnection(), reply({ 'one.txt': '1\n' })],
    })
    if (status) writeConnection(p.dir, status)
    expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
    expect((await causes(p)).filter(([id]) => id === 'app-01.b1.p1')).toEqual([['app-01.b1.p1', 'red', 'infra']])
    expect((await p.board()).tickets[0]).toMatchObject({ column: 'done', passes: 2, spent: 0, free: 1 })
  }
})

test('a status that no probe refreshed for a minute holds no step back', async () => {
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [lostConnection(), reply({ 'one.txt': '1\n' })] })
  writeConnection(p.dir, 'down', Date.now() - 2 * 60_000)
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  expect((await causes(p)).filter(([id]) => id === 'app-01.b1.p1')).toEqual([['app-01.b1.p1', 'red', 'infra']])
})

test('with the status down, a ready grader step waits while the check runs, and it starts when the status says up', async () => {
  const marks = mkdtempSync(join(tmpdir(), 'werk-offline-'))
  try {
    const running = join(marks, 'running')
    const go = join(marks, 'go')
    const p = await open({
      tickets: { '01-one.md': ticketText('One') },
      targets: { test: `touch ${running}; while [ ! -f ${go} ]; do sleep 0.05; done` },
      replies: [reply({ 'one.txt': '1\n' })],
    })
    const ran = p.run(['run', 'app', '--wait'])
    await p.until(async () => existsSync(running), 'the check to run')
    writeConnection(p.dir, 'down')
    writeFileSync(go, '')
    await p.until(
      async () => (await call(p.url, 'pipeline.read', {})).steps.some((s) => s.kind === 'check' && s.result === 'green'),
      'the check to end',
    )
    await Bun.sleep(1200)
    expect(launches(p, 'grader')).toHaveLength(0)
    expect((await p.board()).tickets[0]?.column).toBe('building')
    writeConnection(p.dir, 'up')
    expect((await ran).code).toBe(0)
    expect(launches(p, 'grader').length).toBeGreaterThan(0)
  } finally {
    rmSync(marks, { recursive: true, force: true })
  }
})

import { afterEach, expect, test } from 'bun:test'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readRecords } from '@werk/fake-agent'
import { createFileStore } from '@werk/store-file'
import { cardVersions } from '@werk/tickets'
import { mapPaths } from './mapfolder.ts'
import { edit, reply, result, runProject, say, ticketText } from './run-testkit.ts'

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

const STEP = 'Given a project\nWhen the work is done\nThen the file done.txt exists'
const author = [say(STEP), result(0.1)]
const report = (status = 'bound', extra = '') => say(`{"step":"s1","status":"${status}"${extra},"note":"n"}`)

/** The files of a binder that binds s1: a setup script that builds a git repository base, a run script, and a test that copies the base and looks for a file in the checkout. */
const bound = (look: string, extra = ''): Step[] => [
  edit('held-out/setup.sh', 'mkdir -p "$WERK_HELD_BASE/project"\ngit -C "$WERK_HELD_BASE/project" init -q\n'),
  edit('held-out/run.sh', 'sh "$(dirname "$0")/$1.check.sh"\n'),
  edit(
    'held-out/s1.check.sh',
    `work=$(mktemp -d)\ncp -R "$WERK_HELD_BASE" "$work/copy"\ntest -d "$work/copy/project/.git" || { echo "the copy has no repository"; exit 2; }\n${look}\n`,
  ),
  ...(extra ? [edit('README', extra)] : []),
  report(),
  result(0.2),
]
type Step = ReturnType<typeof edit>

const launches = (p: Project, role: string) => readRecords(p.scriptPath).filter((r) => r.kind === 'launch' && r.role === role)
const heldOf = async (p: Project, id = 'app/01') => (await p.board()).tickets.find((t) => t.id === id)?.held

test('a build starts a step author whose steps sit in the map folder, a binder session names the base folder and holds no project setting, a red step goes back as its text, and the kept test runs on the next pass with no new binder', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: GREEN,
    // Pass 1 does not make the file that the step wants; pass 2 does.
    replies: [reply({ 'one.txt': '1\n' }), reply({ 'done.txt': 'x\n' })],
    authors: [author],
    binders: [bound('test -f "$WERK_HELD_CHECKOUT/done.txt" || { echo "done.txt is missing"; exit 1; }')],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.err).toBe('')
  expect(ran.code).toBe(0)

  // The author has the role and no project setting, and its steps are kept in the map folder, not in a worktree or in the target.
  expect(launches(p, 'step-author')).toHaveLength(1)
  const kept = join(mapPaths(p.dir).folder, 'held-out', 'app-01')
  expect(JSON.parse(readFileSync(join(kept, 'steps.json'), 'utf8')).steps).toEqual([{ id: 's1', text: STEP }])
  expect(p.target.git('ls-files')).not.toContain('held-out')

  // One binder session for the two passes. Its environment names the base folder and holds no setting of the project.
  const binder = launches(p, 'binder')
  expect(binder).toHaveLength(1)
  expect(Object.keys(binder[0]?.env ?? {})).toContain('WERK_HELD_BASE')
  expect(binder[0]?.env?.WERK_HELD_BASE).toMatch(/binder-base$/)
  expect(binder[0]?.env).not.toHaveProperty('WERK_LOG')
  expect(binder[0]?.env).not.toHaveProperty('WERK_BOARD')
  expect(existsSync(join(kept, 'tests', 'setup.sh'))).toBe(true)

  // The second builder pass reads the step and what its test saw, never the test's source.
  const prompts = readRecords(p.scriptPath).filter((r) => r.kind === 'message' && r.role === 'builder')
  expect(prompts).toHaveLength(2)
  const second = prompts[1]?.text ?? ''
  expect(second).toContain(STEP)
  expect(second).toContain('done.txt is missing')
  expect(second).not.toContain('WERK_HELD_CHECKOUT')
  expect(second).not.toContain('mktemp')

  // The step is green on the second pass, and the digest has no line for it.
  expect((await heldOf(p))?.map((h) => [h.step, h.result])).toEqual([['s1', 'green']])
  const board = await p.board()
  expect(board.tickets[0]?.column).toBe('done')
  expect(board.runs[0]?.digest).not.toContain('Held-out')
  // The worktree of the held-out run is gone with the run.
  expect(p.target.git('worktree', 'list').split('\n')).toHaveLength(1)
})

test('a binder that hits its time limit leaves its steps not run, and the pass stays green', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: GREEN,
    replies: [reply({ 'one.txt': '1\n' })],
    authors: [author],
    binders: [[{ wait: 20000 }, result()]],
    env: { WERK_HELD_BINDER_LIMIT_MS: '500' },
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.code).toBe(0)
  const held = await heldOf(p)
  expect(held?.map((h) => [h.step, h.result])).toEqual([['s1', 'not-run']])
  expect(held?.[0]?.note).toContain('time limit')
  const board = await p.board()
  expect(board.tickets[0]).toMatchObject({ column: 'done', passes: 1 })
  expect(board.runs[0]?.digest).toContain('app/01 s1 not run')
  expect(existsSync(join(mapPaths(p.dir).folder, 'held-out', 'app-01', 'tests'))).toBe(false)
})

test('a binder that changes a file outside its folder has its whole report voided, and nothing it wrote is kept', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: GREEN,
    replies: [reply({ 'one.txt': '1\n' })],
    authors: [author],
    binders: [bound('exit 1', 'fitted to the test\n')],
  })
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  const held = await heldOf(p)
  expect(held?.map((h) => [h.step, h.result])).toEqual([['s1', 'not-run']])
  expect(held?.[0]?.note).toContain('README')
  expect(held?.[0]?.note).toContain('void')
  expect(existsSync(join(mapPaths(p.dir).folder, 'held-out', 'app-01', 'tests'))).toBe(false)
  expect((await p.board()).tickets[0]?.column).toBe('done')
  // The product file stays as the target has it.
  expect(readFileSync(join(p.target.dir, 'README'), 'utf8')).toBe('target\n')
})

test('a step that is green on the base commit too leaves the gate, and the digest lists it', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: GREEN,
    replies: [reply({ 'one.txt': '1\n' })],
    authors: [author],
    // README is on the main line already, so the test tests nothing that the ticket built.
    binders: [bound('test -f "$WERK_HELD_CHECKOUT/README"')],
  })
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  const held = await heldOf(p)
  expect(held?.map((h) => [h.step, h.result])).toEqual([['s1', 'left']])
  expect(held?.[0]?.note).toContain('tests nothing')
  const board = await p.board()
  expect(board.tickets[0]).toMatchObject({ column: 'done', passes: 1 })
  expect(board.runs[0]?.digest).toContain('app/01 s1 left the gate')
})

test('a step that is red on two passes in a row leaves the gate on the second, so a wrong test cannot hold the ticket', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: GREEN,
    replies: [reply({ 'one.txt': '1\n' }), reply({ 'two.txt': '2\n' })],
    authors: [author],
    // The second session binds the step once more on pass 2, when the kept test goes red (#val-heldout-rebind-red). Its test is red too.
    binders: [bound('echo "never green"; exit 1'), bound('echo "never green again"; exit 1')],
  })
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  expect(launches(p, 'binder')).toHaveLength(2)
  const held = await heldOf(p)
  expect(held?.map((h) => [h.step, h.result])).toEqual([['s1', 'left']])
  expect(held?.[0]?.note).toContain('the kept test saw')
  expect(held?.[0]?.note).toContain('never green again')
  const board = await p.board()
  expect(board.tickets[0]).toMatchObject({ column: 'done', passes: 2 })
  expect(board.runs[0]?.digest).toContain('app/01 s1 left the gate')
  // The kept tests are the first ones: the new test failed, so it did not replace them.
  expect(readdirSync(join(mapPaths(p.dir).folder, 'held-out', 'app-01', 'tests')).sort()).toEqual(['run.sh', 's1.check.sh', 'setup.sh'])
})

test('a build whose step author fails has no held-out steps, and its passes are not held up', async () => {
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [reply({ 'one.txt': '1\n' })] })
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  expect(await heldOf(p)).toBeUndefined()
  expect(launches(p, 'binder')).toHaveLength(0)
  expect((await p.board()).tickets[0]?.column).toBe('done')
})

const OLD = 'Given a project\nWhen the work is done\nThen the file old.txt exists'
const NEW = 'Given a project\nWhen the work is done\nThen the file done.txt exists'

/** Writes the steps of app/01 as an earlier build left them, written from the card `app` as it was, then retitles the card: the steps are stale. */
async function staleSteps(p: Project): Promise<void> {
  const log = mapPaths(p.dir).log
  const events = readFileSync(log, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
  const folder = join(mapPaths(p.dir).folder, 'held-out', 'app-01')
  mkdirSync(folder, { recursive: true })
  const versions = { s1: cardVersions(events, ['app']) }
  writeFileSync(join(folder, 'steps.json'), JSON.stringify({ ticket: 'app/01', steps: [{ id: 's1', text: OLD, cards: ['app'] }], versions }))
  await createFileStore(log).append([{ type: 'map:retitled', at: '2026-01-02T00:00:00Z', actor: 't', id: 'app', title: 'A new title' }] as never)
}

const messages = (p: Project, role: string) => readRecords(p.scriptPath).filter((r) => r.kind === 'message' && r.role === role)

test('a step whose source card was retitled goes back to the step author and is rewritten before it runs, with the versions it now rests on', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: GREEN,
    replies: [reply({ 'done.txt': 'x\n' })],
    authors: [[say(`### s1\n${NEW}\nCards: app`), result(0.1)]],
    binders: [bound('test -f "$WERK_HELD_CHECKOUT/done.txt"')],
  })
  await staleSteps(p)
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)

  const asked = messages(p, 'step-author')
  expect(asked).toHaveLength(1)
  expect(asked[0]?.text).toContain('Steps to rewrite')
  expect(asked[0]?.text).toContain(OLD)
  // The binder binds the rewritten step, never the old one.
  expect(messages(p, 'binder')[0]?.text).toContain(NEW)
  expect(messages(p, 'binder')[0]?.text).not.toContain('old.txt')
  const file = JSON.parse(readFileSync(join(mapPaths(p.dir).folder, 'held-out', 'app-01', 'steps.json'), 'utf8'))
  expect(file.steps).toEqual([{ id: 's1', text: NEW, cards: ['app'] }])
  expect(file.versions.s1.app).toBeGreaterThan(0)
  expect((await heldOf(p))?.map((h) => [h.step, h.result])).toEqual([['s1', 'green']])
})

test('a rewritten step drops its kept test for the old text, so the binder binds the new text again', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: GREEN,
    replies: [reply({ 'done.txt': 'x\n' })],
    authors: [[say(`### s1\n${NEW}\nCards: app`), result(0.1)]],
    binders: [bound('test -f "$WERK_HELD_CHECKOUT/done.txt"')],
  })
  await staleSteps(p)
  // An earlier build bound s1 on the old text and kept a test for it, which would pass whatever the new text says.
  const held = join(mapPaths(p.dir).folder, 'held-out', 'app-01')
  mkdirSync(join(held, 'tests'), { recursive: true })
  writeFileSync(join(held, 'tests', 's1.check.sh'), 'exit 0\n')
  writeFileSync(join(held, 'state.json'), JSON.stringify({ bound: ['s1'], proven: ['s1'], red: [], left: {} }))
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  expect(launches(p, 'binder')).toHaveLength(1)
  expect(readFileSync(join(held, 'tests', 's1.check.sh'), 'utf8')).toContain('done.txt')
  expect((await heldOf(p))?.map((h) => [h.step, h.result])).toEqual([['s1', 'green']])
})

test('a stale step that the step author cannot rewrite is not run, and the pass is not held up', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: GREEN,
    replies: [reply({ 'done.txt': 'x\n' })],
    authors: [[say('I could not decide.'), result(0.1)]],
    binders: [bound('exit 1')],
  })
  await staleSteps(p)
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  expect(launches(p, 'binder')).toHaveLength(0)
  const held = await heldOf(p)
  expect(held?.map((h) => [h.step, h.result])).toEqual([['s1', 'not-run']])
  expect(held?.[0]?.note).toContain('could not rewrite it')
  expect((await p.board()).tickets[0]).toMatchObject({ column: 'done', passes: 1 })
})

test('a kept test that fails is bound once more from the step text, and a passing new test replaces it and turns the step green', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One') },
    targets: GREEN,
    replies: [reply({ 'one.txt': '1\n' }), reply({ 'two.txt': '2\n' })],
    authors: [author],
    // The first test never passes. The test of the second session looks for what pass 1 built.
    binders: [bound('echo "no Rename button"; exit 1'), bound('test -f "$WERK_HELD_CHECKOUT/one.txt"')],
  })
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  expect(launches(p, 'binder')).toHaveLength(2)
  expect(messages(p, 'binder')[1]?.text).toContain('write the test from the step text alone')
  expect(messages(p, 'binder')[1]?.text).not.toContain('no Rename button')
  expect((await heldOf(p))?.map((h) => [h.step, h.result])).toEqual([['s1', 'green']])
  const kept = readFileSync(join(mapPaths(p.dir).folder, 'held-out', 'app-01', 'tests', 's1.check.sh'), 'utf8')
  expect(kept).toContain('one.txt')
  expect(kept).not.toContain('no Rename button')
  const board = await p.board()
  expect(board.tickets[0]).toMatchObject({ column: 'done', passes: 2 })
  expect(board.runs[0]?.digest).not.toContain('s1')
})

const CAPABILITY = (owner: string) => say(`{"step":"s1","status":"unbound","capability":"the export operation","owner":"${owner}","note":"n"}`)

test('a step that needs an operation an unmerged ticket owns ends as not run, and the final run on the merged tree binds it', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One'), '02-two.md': ticketText('Two', '1') },
    targets: GREEN,
    replies: [reply({ 'one.txt': '1\n' }), reply({ 'two.txt': '2\n' })],
    authors: [author, author],
    binders: [
      // Ticket 1's step needs what ticket 2 builds, and ticket 2 is not merged.
      [CAPABILITY('app/02'), result(0.2)],
      // Ticket 2's own step, bound in its build.
      bound('test -f "$WERK_HELD_CHECKOUT/two.txt"'),
      // The final run binds ticket 1's step through the merged operation.
      bound('test -f "$WERK_HELD_CHECKOUT/two.txt"'),
    ],
  })
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  const first = messages(p, 'binder')[0]?.text ?? ''
  expect(first).toContain('- app/02:')
  const tickets = (await p.board()).tickets
  // Not run, and not red: ticket 1 merged in one pass.
  expect(tickets.find((t) => t.id === 'app/01')).toMatchObject({ column: 'done', passes: 1 })
  expect(tickets.find((t) => t.id === 'app/01')?.held?.map((h) => [h.step, h.result])).toEqual([['s1', 'not-run']])
  expect(tickets.find((t) => t.id === 'app/01')?.held?.[0]?.note).toContain('app/02')
  // The final run bound it once ticket 2 merged, and it is green there.
  expect(launches(p, 'binder')).toHaveLength(3)
  expect(tickets.find((t) => t.id === 'app/01')?.heldFinal?.map((h) => [h.step, h.result])).toEqual([['s1', 'green']])
})

test('the final run lists a step that went red on the merged tree, with the output of both tests, and the run ends with G2 open', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One'), '02-two.md': ticketText('Two', '1') },
    targets: GREEN,
    // Ticket 2 overwrites what ticket 1 built.
    replies: [reply({ 'one.txt': '1\n' }), reply({ 'one.txt': '2\n', 'two.txt': '2\n' })],
    authors: [author, author],
    binders: [
      bound('grep -qx 1 "$WERK_HELD_CHECKOUT/one.txt" || { echo "one.txt changed"; exit 1; }'),
      bound('test -f "$WERK_HELD_CHECKOUT/two.txt"'),
      // The final run binds ticket 1's step once more, and the new test fails too.
      bound('echo "one.txt still changed"; exit 1'),
    ],
  })
  const ran = await p.run(['run', 'app', '--wait'])
  expect(ran.code).toBe(0)
  const board = await p.board()
  const first = board.tickets.find((t) => t.id === 'app/01')
  expect(first?.heldFinal?.map((h) => [h.step, h.result])).toEqual([['s1', 'red']])
  expect(first?.heldFinal?.[0]?.note).toContain('one.txt changed')
  expect(first?.heldFinal?.[0]?.note).toContain('one.txt still changed')
  // The final run filed nothing and moved nothing: both tickets are done, and the digest lists the step apart from the not-run steps.
  expect(board.tickets.map((t) => t.column)).toEqual(['done', 'done'])
  const digest = board.runs[0]?.digest ?? ''
  expect(digest).toContain('## Held-out steps red in the final run\n- app/01 s1 red in the final run')
  expect(digest).not.toContain('not run in the final run')
  expect(board.runs[0]?.gate).toBe('open')
})

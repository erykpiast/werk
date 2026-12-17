import { afterEach, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readRecords } from '@werk/fake-agent'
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
    binders: [bound('echo "never green"; exit 1')],
  })
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  expect(launches(p, 'binder')).toHaveLength(1)
  const held = await heldOf(p)
  expect(held?.map((h) => [h.step, h.result])).toEqual([['s1', 'left']])
  const board = await p.board()
  expect(board.tickets[0]).toMatchObject({ column: 'done', passes: 2 })
  expect(board.runs[0]?.digest).toContain('app/01 s1 left the gate')
  // No pass ran a second binder, and the folder of kept tests holds the files of the first.
  expect(readdirSync(join(mapPaths(p.dir).folder, 'held-out', 'app-01', 'tests')).sort()).toEqual(['run.sh', 's1.check.sh', 'setup.sh'])
})

test('a build whose step author fails has no held-out steps, and its passes are not held up', async () => {
  const p = await open({ tickets: { '01-one.md': ticketText('One') }, targets: GREEN, replies: [reply({ 'one.txt': '1\n' })] })
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  expect(await heldOf(p)).toBeUndefined()
  expect(launches(p, 'binder')).toHaveLength(0)
  expect((await p.board()).tickets[0]?.column).toBe('done')
})

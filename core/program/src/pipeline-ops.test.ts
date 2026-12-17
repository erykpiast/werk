import { afterEach, expect, test } from 'bun:test'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Core, startCore } from './core.ts'
import { createMap, mapPaths } from './mapfolder.ts'
import { testPorts, tmpProject } from './testkit.ts'
import { call, streamItems, WireError } from './wire-client.ts'

const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

const git = (cwd: string, ...args: string[]) =>
  Bun.spawnSync(['git', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' })
const gitOut = (cwd: string, ...args: string[]) =>
  git(cwd, ...args)
    .stdout.toString()
    .trim()

/** A project with a map, a git repository around it, and a core. `codeRepo` names the folder that holds the pipeline code. */
async function open(options: { codeRepo?: string } = {}) {
  const project = tmpProject('shop', { git: true })
  cleanups.push(project.dispose)
  await createMap(project.dir)
  const core: Core = await startCore({ root: project.dir, ports: testPorts(), ...options })
  cleanups.push(() => core.stop())
  const paths = mapPaths(project.dir)
  const lines = () =>
    readFileSync(paths.pipelineLog, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Record<string, unknown>)
  return { ...project, core, paths, lines }
}

const cost = (usd: number) => ({ usd, tokens: { input: 100, output: 20, cacheRead: 5, cacheWrite: 1 } })
const actor = 'pipeline'

test('a started and an ended event of one step fold into one step with its wall time, cost and result', async () => {
  const { core, lines } = await open()
  await call(core.url, 'pipeline.start', { run: 'b1', step: 'pass1', kind: 'session', actor })
  await call(core.url, 'pipeline.end', { run: 'b1', step: 'pass1', wallMs: 1200, result: 'green', cost: cost(0.5), actor })
  const view = await call(core.url, 'pipeline.read', {})
  expect(view.steps).toHaveLength(1)
  expect(view.steps[0]).toMatchObject({ run: 'b1', id: 'pass1', kind: 'session', wallMs: 1200, result: 'green', cost: cost(0.5) })
  expect(lines().map((l) => l.type)).toEqual(['pipeline:started', 'pipeline:ended'])
  expect(lines()[0]).toMatchObject({ actor, run: 'b1', step: 'pass1' })
})

test('an ended event for a step that never started is refused, and a bad line already in the log is set aside with its position', async () => {
  const { core, paths } = await open()
  const error = await call(core.url, 'pipeline.end', { run: 'b1', step: 'ghost', wallMs: 1, result: 'green', actor }).catch((e) => e)
  expect(error).toBeInstanceOf(WireError)
  expect(error.code).toBe('refused')
  expect(existsSync(paths.pipelineLog)).toBe(false)

  writeFileSync(
    paths.pipelineLog,
    `${JSON.stringify({ type: 'pipeline:ended', at: 't', actor, run: 'b1', step: 'ghost', wallMs: 1, result: 'green' })}\n`,
  )
  await call(core.url, 'pipeline.start', { run: 'b1', step: 'a', kind: 'check', actor })
  const view = await call(core.url, 'pipeline.read', {})
  expect(view.setAside).toEqual([{ line: 1, type: 'pipeline:ended', why: 'no started step ghost in run b1' }])
  expect(view.steps).toHaveLength(1)
})

test('a cost correction replaces the cost in the fold, and the original line stays in the log', async () => {
  const { core, lines } = await open()
  await call(core.url, 'pipeline.start', { run: 'b1', step: 'pass1', kind: 'session', actor })
  await call(core.url, 'pipeline.end', { run: 'b1', step: 'pass1', wallMs: 5, result: 'green', cost: cost(1), actor })
  await call(core.url, 'pipeline.correct-cost', { run: 'b1', step: 'pass1', cost: cost(2.5), actor })
  expect((await call(core.url, 'pipeline.read', {})).steps[0]?.cost).toEqual(cost(2.5))
  expect(lines()).toHaveLength(3)
  expect(lines()[1]?.cost).toEqual(cost(1))
})

test('a session transcript and a check output each go to one untracked file, and the ended event names it', async () => {
  const { core, paths, dir, lines } = await open()
  await call(core.url, 'pipeline.start', { run: 'b1', step: 'pass1', kind: 'session', actor })
  const session = await call(core.url, 'pipeline.end', {
    run: 'b1',
    step: 'pass1',
    wallMs: 9,
    result: 'green',
    cost: cost(1),
    detail: { kind: 'transcript', text: 'the whole transcript' },
    actor,
  })
  await call(core.url, 'pipeline.start', { run: 'b1', step: 'unit', kind: 'check', parent: 'pass1', actor })
  const check = await call(core.url, 'pipeline.end', {
    run: 'b1',
    step: 'unit',
    wallMs: 70,
    result: 'red',
    gate: 'unit',
    cause: 'code',
    exitCode: 1,
    detail: { kind: 'check', text: 'FAIL line one\nline two' },
    actor,
  })
  expect(session.detail).toBe(join('transcripts', 'b1.pass1.txt'))
  expect(check.detail).toBe(join('checks', 'b1.unit.txt'))
  expect(readFileSync(join(paths.folder, session.detail as string), 'utf8')).toBe('the whole transcript')
  expect(readFileSync(join(paths.folder, check.detail as string), 'utf8')).toBe('FAIL line one\nline two')

  const ended = lines().filter((l) => l.type === 'pipeline:ended')
  expect(ended[0]?.detail).toBe(session.detail)
  // The log keeps the exit code and the time of the check, and none of its output.
  expect(ended[1]).toMatchObject({ exitCode: 1, wallMs: 70, detail: check.detail })
  expect(JSON.stringify(ended[1])).not.toContain('line two')

  expect(gitOut(dir, 'check-ignore', join('.werk', session.detail as string))).not.toBe('')
  expect(gitOut(dir, 'check-ignore', join('.werk', check.detail as string))).not.toBe('')
  expect(git(dir, 'check-ignore', '-q', '.werk/pipeline.jsonl').exitCode).toBe(1)
})

test('a step id that could point out of the detail folder is refused before any file is written', async () => {
  const { core, paths } = await open()
  const error = await call(core.url, 'pipeline.end', {
    run: 'b1',
    step: '../../escape',
    wallMs: 1,
    result: 'green',
    detail: { kind: 'transcript', text: 'x' },
    actor,
  }).catch((e) => e)
  expect(error.code).toBe('refused')
  expect(existsSync(paths.transcripts)).toBe(false)
  const noText = await call(core.url, 'pipeline.end', {
    run: 'b1',
    step: 'a',
    wallMs: 1,
    result: 'green',
    detail: { kind: 'other', text: 'x' } as never,
    actor,
  }).catch((e) => e)
  expect(noText.code).toBe('bad-request')
})

test('the first write adds the ignore rules in a project whose ignore file lacks them, so the detail files stay untracked and the log stays tracked', async () => {
  const { core, paths, dir } = await open()
  // A map from before the rules: the ignore file ignores everything but the decision log.
  writeFileSync(paths.ignore, '*\n!.gitignore\n!log.jsonl\n')
  await call(core.url, 'pipeline.start', { run: 'b1', step: 'a', kind: 'session', actor })
  const text = readFileSync(paths.ignore, 'utf8')
  for (const rule of ['/transcripts/', '/checks/', '/patches/', '!pipeline.jsonl']) expect(text).toContain(rule)
  expect(text.startsWith('*\n!.gitignore\n!log.jsonl\n')).toBe(true)
  expect(git(dir, 'check-ignore', '-q', '.werk/transcripts/b1.a.txt').exitCode).toBe(0)
  expect(git(dir, 'check-ignore', '-q', '.werk/checks/b1.a.txt').exitCode).toBe(0)
  expect(git(dir, 'check-ignore', '-q', '.werk/pipeline.jsonl').exitCode).toBe(1)

  // A second write adds nothing.
  await call(core.url, 'pipeline.end', { run: 'b1', step: 'a', wallMs: 1, result: 'green', actor })
  expect(readFileSync(paths.ignore, 'utf8')).toBe(text)
})

test('the first write makes the ignore file when the map folder has none, and a file with no final newline stays readable', async () => {
  const { core, paths, dir } = await open()
  const { rmSync } = await import('node:fs')
  rmSync(paths.ignore)
  await call(core.url, 'pipeline.start', { run: 'b1', step: 'a', kind: 'session', actor })
  expect(git(dir, 'check-ignore', '-q', '.werk/transcripts/b1.a.txt').exitCode).toBe(0)
  expect(git(dir, 'check-ignore', '-q', '.werk/pipeline.jsonl').exitCode).toBe(1)

  writeFileSync(paths.ignore, 'notes.txt')
  await call(core.url, 'pipeline.start', { run: 'b1', step: 'b', kind: 'session', actor })
  expect(readFileSync(paths.ignore, 'utf8').split('\n').slice(0, 2)).toEqual(['notes.txt', '/transcripts/'])
})

test('a write sends the bare pipeline signal to an open event stream', async () => {
  const { core } = await open()
  const abort = new AbortController()
  const iterator = streamItems(core.url, 2, abort.signal)[Symbol.asyncIterator]()
  const next = iterator.next()
  await call(core.url, 'pipeline.start', { run: 'b1', step: 'a', kind: 'session', actor })
  expect((await next).value).toEqual({ kind: 'pipeline' })
  abort.abort()
})

/** A git repository with one commit, standing in for werk's own repository. */
function codeRepo() {
  const project = tmpProject('code', { git: true })
  cleanups.push(project.dispose)
  writeFileSync(join(project.dir, 'a.ts'), 'export const a = 1\n')
  git(project.dir, 'add', '.')
  git(project.dir, 'commit', '-q', '-m', 'first')
  return project.dir
}

test('a stamp on a clean tree records the commit only', async () => {
  const repo = codeRepo()
  const { core, paths } = await open({ codeRepo: repo })
  const stamp = await call(core.url, 'pipeline.stamp', { run: 'b1', actor })
  expect(stamp).toEqual({ run: 'b1', commit: gitOut(repo, 'rev-parse', 'HEAD') })
  expect(existsSync(paths.patches)).toBe(false)
  expect((await call(core.url, 'pipeline.read', {})).stamps).toEqual([stamp])
})

test('a stamp on a tree with uncommitted changes records a hash, keeps a patch under it, and is not refused', async () => {
  const repo = codeRepo()
  writeFileSync(join(repo, 'a.ts'), 'export const a = 2\n')
  writeFileSync(join(repo, 'new.ts'), 'export const b = 3\n')
  const { core, paths } = await open({ codeRepo: repo })
  const stamp = await call(core.url, 'pipeline.stamp', { run: 'b1', actor })
  expect(stamp.commit).toBe(gitOut(repo, 'rev-parse', 'HEAD'))
  expect(stamp.changes).toMatch(/^[0-9a-f]{16}$/)
  const patch = readFileSync(join(paths.patches, `${stamp.changes}.patch`), 'utf8')
  expect(patch).toContain('+export const a = 2')
  expect(patch).toContain('+export const b = 3')

  // The same changes give the same hash, and other changes give another.
  expect((await call(core.url, 'pipeline.stamp', { run: 'b2', actor })).changes).toBe(stamp.changes)
  writeFileSync(join(repo, 'a.ts'), 'export const a = 4\n')
  expect((await call(core.url, 'pipeline.stamp', { run: 'b3', actor })).changes).not.toBe(stamp.changes)

  // The patch rebuilds the version: it applies to the recorded commit.
  const rebuilt = tmpProject('rebuilt', { git: true })
  cleanups.push(rebuilt.dispose)
  writeFileSync(join(rebuilt.dir, 'a.ts'), 'export const a = 1\n')
  expect(git(rebuilt.dir, 'apply', '--check', join(paths.patches, `${stamp.changes}.patch`)).exitCode).toBe(0)
})

test('a stamp ignores a node_modules entry, and a code folder that is no repository refuses the stamp', async () => {
  const repo = codeRepo()
  const { symlinkSync } = await import('node:fs')
  symlinkSync(repo, join(repo, 'node_modules'))
  const { core } = await open({ codeRepo: repo })
  expect((await call(core.url, 'pipeline.stamp', { run: 'b1', actor })).changes).toBeUndefined()

  const bare = tmpProject('plain')
  cleanups.push(bare.dispose)
  const other = await open({ codeRepo: bare.dir })
  const error = await call(other.core.url, 'pipeline.stamp', { run: 'b1', actor }).catch((e) => e)
  expect(error.code).toBe('refused')
  const badRun = await call(core.url, 'pipeline.stamp', { run: 'a/b', actor }).catch((e) => e)
  expect(badRun.code).toBe('refused')
})

test('a write with no actor is refused, and the read needs no token', async () => {
  const { core } = await open()
  const error = await call(core.url, 'pipeline.start', { run: 'b1', step: 'a', kind: 'session' } as never).catch((e) => e)
  expect(error.code).toBe('bad-request')
  const read = await fetch(`${core.url}/api/pipeline.read`, { method: 'POST', body: '{}' })
  expect(read.status).toBe(200)
  const write = await fetch(`${core.url}/api/pipeline.start`, { method: 'POST', body: '{}' })
  expect(write.status).toBe(403)
})

test('a started step that a builder pass starts carries the number of that pass, and a pass number that is not a whole number from 1 is refused', async () => {
  const { core, lines } = await open()
  await call(core.url, 'pipeline.start', { run: 'b1', step: 'w-01.b1.p2.check-lint', kind: 'check', pass: 2, actor })
  await call(core.url, 'pipeline.start', { run: 'b1', step: 'w-01.b1.call', kind: 'overseer', actor })
  const view = await call(core.url, 'pipeline.read', {})
  expect(view.steps.map((step) => step.pass)).toEqual([2, undefined])
  expect(lines()[0]).toMatchObject({ pass: 2 })
  const error = await call(core.url, 'pipeline.start', { run: 'b1', step: 'x', kind: 'check', pass: 0, actor }).catch((e) => e)
  expect(error.code).toBe('refused')
})

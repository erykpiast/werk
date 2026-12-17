import { afterEach, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { testRunEnv } from './env.ts'

const CHECK = join(import.meta.dir, 'subagent-links.ts')
const REPO = join(import.meta.dir, '..')
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A scratch repository with one shipped subagent. */
function repo() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'werk-links-')))
  dirs.push(dir)
  mkdirSync(join(dir, 'core/program/agents/subagents'), { recursive: true })
  mkdirSync(join(dir, '.claude/agents'), { recursive: true })
  writeFileSync(join(dir, 'core/program/agents/subagents/scope.md'), '---\nname: scope\n---\nPrompt\n')
  return dir
}

async function run(dir: string) {
  const { env, dispose } = testRunEnv()
  const proc = Bun.spawn([process.execPath, CHECK, dir], { cwd: dir, env, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
  dispose()
  return { out, err, code }
}

test('a link to the shipped file passes', async () => {
  const dir = repo()
  symlinkSync('../../core/program/agents/subagents/scope.md', join(dir, '.claude/agents/scope.md'))
  const result = await run(dir)
  expect(result.code).toBe(0)
  expect(result.out).toContain('subagent links ok: 1 shipped')
})

test('a plain file in place of the link fails the check', async () => {
  const dir = repo()
  writeFileSync(join(dir, '.claude/agents/scope.md'), '---\nname: scope\n---\nPrompt\n')
  const result = await run(dir)
  expect(result.code).toBe(1)
  expect(result.out).toContain('.claude/agents/scope.md is a plain file')
  expect(result.err).toContain('subagent links failed: 1 problem')
})

test('a missing link and a link elsewhere fail the check', async () => {
  const dir = repo()
  expect((await run(dir)).out).toContain('is missing')
  writeFileSync(join(dir, 'other.md'), 'x')
  symlinkSync('../../other.md', join(dir, '.claude/agents/scope.md'))
  expect((await run(dir)).out).toContain('links elsewhere')
})

test('a subagent that only development uses stays a plain file and is ignored', async () => {
  const dir = repo()
  symlinkSync('../../core/program/agents/subagents/scope.md', join(dir, '.claude/agents/scope.md'))
  writeFileSync(join(dir, '.claude/agents/dev-only.md'), 'plain')
  expect((await run(dir)).code).toBe(0)
})

test("werk's own repository links every shipped subagent", async () => {
  const result = await run(REPO)
  expect(result.out).toContain('subagent links ok')
  expect(result.code).toBe(0)
})

test('the lint task ends with the check', async () => {
  const file = (await Bun.file(join(REPO, 'package.json')).json()) as { scripts: Record<string, string> }
  expect(file.scripts.lint?.endsWith('bun tools/subagent-links.ts')).toBe(true)
})

import { expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')
const settings = JSON.parse(read('.claude/settings.json')) as { permissions: { allow: string[]; ask: string[] }; hooks: Record<string, unknown> }

test('the shared settings allow make and werk, and ask before accept, remove and restore', () => {
  expect(settings.permissions.allow).toEqual(['Bash(make:*)', 'Bash(werk:*)'])
  expect(settings.permissions.ask).toEqual(['Bash(werk accept:*)', 'Bash(werk remove:*)', 'Bash(werk restore:*)'])
})

test('the personal settings file is ignored, and the repository has no project skills or MCP servers', () => {
  expect(read('.gitignore').split('\n')).toContain('.claude/settings.local.json')
  for (const path of ['.claude/skills', '.mcp.json']) expect(existsSync(join(root, path)), path).toBe(false)
})

test('CLAUDE.md is one line that imports AGENTS.md', () => {
  expect(read('CLAUDE.md').trim()).toBe('@AGENTS.md')
})

test('AGENTS.md names the make target of each check and tells the agent to list the build-rule cards', () => {
  const agents = read('AGENTS.md')
  for (const target of ['lint', 'typecheck', 'test', 'test-coverage']) expect(agents).toContain(`make ${target}`)
  expect(agents).toContain('werk show how')
})

test('a make target and a hook command exist for the end-of-turn hook', () => {
  expect(JSON.stringify(settings.hooks.Stop)).toContain('make -s hook')
  expect(read('Makefile')).toMatch(/^hook:.*## /m)
})

test('the CI workflow installs the pinned Bun, the browser, runs every check and starts werk once', () => {
  const ci = read('.github/workflows/ci.yml')
  expect(ci).toContain('bun-version-file: .bun-version')
  for (const target of ['lint', 'typecheck', 'test-coverage', 'smoke', 'e2e']) expect(ci).toContain(`make ${target}`)
  expect(ci).toMatch(/push:\s+branches: \[main\]/)
  expect(ci).toContain('pull_request')
})

test('werk starts once and serves its map', async () => {
  const proc = Bun.spawn([process.execPath, join(root, 'tools/smoke.ts')], {
    stdout: 'pipe',
    stderr: 'pipe',
    env: process.env as Record<string, string>,
  })
  const out = await new Response(proc.stdout).text()
  expect(await proc.exited).toBe(0)
  expect(out).toContain('werk serves its map')
})

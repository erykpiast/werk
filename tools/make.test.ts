import { afterAll, expect, test } from 'bun:test'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const pinned = readFileSync(join(root, '.bun-version'), 'utf8').trim()

// A program named bun that reports another version, first on the search list.
const fake = mkdtempSync(join(tmpdir(), 'werk-fake-bun-'))
writeFileSync(join(fake, 'bun'), '#!/bin/sh\necho 1.2.3\n')
chmodSync(join(fake, 'bun'), 0o755)
afterAll(() => rmSync(fake, { recursive: true, force: true }))

async function make(args: string[], path = process.env.PATH ?? '') {
  const proc = Bun.spawn(['make', '-C', root, ...args], { env: { ...process.env, PATH: path }, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
  return { out, err, code }
}

/** The targets that have a description, as [name, description]. */
function listed(): [string, string][] {
  const tasks: [string, string][] = []
  for (const line of readFileSync(join(root, 'Makefile'), 'utf8').split('\n')) {
    const match = /^([a-z0-9-]+):.*## (.+)$/.exec(line)
    if (match) tasks.push([match[1] as string, match[2] as string])
  }
  return tasks
}

test('the pinned version file holds the version of the Bun that runs the tests', () => {
  expect(pinned).toBe('1.4.1')
  expect(Bun.version).toBe(pinned)
})

test('make with no target lists every task with its description', async () => {
  const result = await make([])
  expect(result.code).toBe(0)
  const tasks = listed()
  for (const name of ['dev', 'build-client', 'test', 'test-coverage', 'e2e', 'typecheck', 'lint', 'fix', 'check'])
    expect(tasks.map(([n]) => n)).toContain(name)
  for (const [name, description] of tasks)
    expect(result.out).toMatch(new RegExp(`^${name}\\s+${description.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'))
})

test('every make target stops with both versions and the install hint when the installed Bun is not the pinned one', async () => {
  const targets = ['help', 'bun-version', 'deps', ...listed().map(([name]) => name)]
  for (const target of targets) {
    const result = await make([target], `${fake}:${process.env.PATH}`)
    expect(result.code, target).not.toBe(0)
    const text = result.out + result.err
    expect(text, target).toContain(`werk needs Bun ${pinned}`)
    expect(text, target).toContain('found: 1.2.3')
    expect(text, target).toContain(`bash -s bun-v${pinned}`)
  }
})

test('make with no target also stops on a wrong Bun', async () => {
  const result = await make([], `${fake}:${process.env.PATH}`)
  expect(result.code).not.toBe(0)
  expect(result.out + result.err).toContain('found: 1.2.3')
})

test('a missing Bun is reported as none', async () => {
  const result = await make(['bun-version'], '/usr/bin:/bin')
  expect(result.code).not.toBe(0)
  expect(result.out + result.err).toContain('found: none')
})

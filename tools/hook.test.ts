import { afterEach, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const HOOK = join(import.meta.dir, 'hook.ts')
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A git project whose fix script replaces qq with zz in the files it gets, and whose fast check fails while a file holds the word BAD. */
function project() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'werk-hook-')))
  dirs.push(dir)
  Bun.spawnSync(['git', 'init', '-q'], { cwd: dir })
  writeFileSync(join(dir, 'fix.ts'), "for (const f of process.argv.slice(2)) await Bun.write(f, (await Bun.file(f).text()).replace(/qq/g, 'zz'))\n")
  writeFileSync(
    join(dir, 'check.ts'),
    "const t = await Bun.file('a.ts').text()\nif (t.includes('bad')) { console.error('type error in a.ts'); process.exit(1) }\n",
  )
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ scripts: { fix: 'bun fix.ts', typecheck: 'bun check.ts' }, hook: { fast: ['typecheck'] } }),
  )
  mkdirSync(join(dir, 'sub'))
  return dir
}

async function hook(dir: string, active = false) {
  const proc = Bun.spawn([process.execPath, HOOK], {
    cwd: dir,
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
    stdin: new Blob([JSON.stringify({ stop_hook_active: active })]),
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const out = await new Response(proc.stdout).text()
  await proc.exited
  return out ? (JSON.parse(out) as { decision: string; reason: string }) : undefined
}

test('a turn that changed no source file runs no step', async () => {
  const dir = project()
  writeFileSync(join(dir, 'notes.md'), 'bad')
  writeFileSync(join(dir, 'a.ts'), 'bad')
  expect(await hook(dir)).toBeDefined()
  // The same files again: nothing changed since the last run, so nothing runs and nothing blocks.
  expect(await hook(dir)).toBeUndefined()
})

test('the hook fixes a changed file and hands a remaining error back to the agent', async () => {
  const dir = project()
  writeFileSync(join(dir, 'a.ts'), 'qq bad')
  const result = await hook(dir)
  expect(readFileSync(join(dir, 'a.ts'), 'utf8')).toBe('zz bad')
  expect(result?.decision).toBe('block')
  expect(result?.reason).toContain('type error in a.ts')
})

test('after the agent fixes the error, the next turn ends clean', async () => {
  const dir = project()
  writeFileSync(join(dir, 'a.ts'), 'bad')
  await hook(dir)
  writeFileSync(join(dir, 'a.ts'), 'good')
  expect(await hook(dir)).toBeUndefined()
})

test('a second block in a row is not sent', async () => {
  const dir = project()
  writeFileSync(join(dir, 'a.ts'), 'bad')
  expect(await hook(dir, true)).toBeUndefined()
})

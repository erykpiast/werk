import { afterEach, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { testRunEnv } from './env.ts'

const GATE = join(import.meta.dir, 'coverage.ts')
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A scratch folder with files, and a list that names the pure ones. */
function scratch(files: Record<string, string>, list: string[]) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'werk-gate-')))
  dirs.push(dir)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  writeFileSync(join(dir, 'list.txt'), `${list.join('\n')}\n`)
  return dir
}

async function gate(dir: string) {
  const { env, dispose } = testRunEnv()
  const proc = Bun.spawn([process.execPath, GATE, 'list.txt'], { cwd: dir, env, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
  dispose()
  return { out, err, code }
}

const adder = 'export const add = (a: number, b: number) => a + b\n'
const testOf = (file: string, body: string) =>
  `import { expect, test } from 'bun:test'\nimport { add } from './${file}.ts'\ntest('t', () => { ${body} })\n`

test('the gate fails when a listed pure file has no own test file, and names the missing file', async () => {
  const dir = scratch({ 'lib/add.ts': adder }, ['lib/add.ts'])
  const result = await gate(dir)
  expect(result.code).toBe(1)
  expect(result.out).toContain('FAIL')
  expect(result.out).toContain('no own test file: lib/add.test.ts')
})

test('the gate passes a listed file that its own test covers fully', async () => {
  const dir = scratch({ 'lib/add.ts': adder, 'lib/add.test.ts': testOf('add', 'expect(add(1, 2)).toBe(3)') }, ['lib/add.ts'])
  const result = await gate(dir)
  expect(result.code).toBe(0)
  expect(result.out).toContain('PASS')
  expect(result.out).toContain('coverage ok: 1 pure files')
})

test('the gate fails a file whose own test runs under 90% of its lines', async () => {
  const half = 'export function pick(n: number) {\n  if (n > 0) {\n    return 1\n  }\n  return 2\n}\n'
  const test1 = "import { expect, test } from 'bun:test'\nimport { pick } from './half.ts'\ntest('t', () => { expect(pick(1)).toBe(1) })\n"
  const dir = scratch({ 'half.ts': half, 'half.test.ts': test1 }, ['half.ts'])
  const result = await gate(dir)
  expect(result.code).toBe(1)
  expect(result.out).toMatch(/FAIL\s+\d+\.\d%\s+half\.ts/)
})

test('lines that another file test runs do not count: a caller test cannot lift a file with no test of its own', async () => {
  const caller = "import { add } from './add.ts'\nexport const twice = (n: number) => add(n, n)\n"
  const files = {
    'add.ts': adder,
    'twice.ts': caller,
    'twice.test.ts': "import { expect, test } from 'bun:test'\nimport { twice } from './twice.ts'\ntest('t', () => { expect(twice(2)).toBe(4) })\n",
  }
  const result = await gate(scratch(files, ['add.ts', 'twice.ts']))
  expect(result.code).toBe(1)
  expect(result.out).toMatch(/PASS\s+100\.0%\s+twice\.ts/)
  expect(result.out).toContain('no own test file: add.test.ts')
})

test('the gate fails a file whose own test fails', async () => {
  const dir = scratch({ 'add.ts': adder, 'add.test.ts': testOf('add', 'expect(add(1, 2)).toBe(99)') }, ['add.ts'])
  const result = await gate(dir)
  expect(result.code).toBe(1)
  expect(result.out).toContain('its own test failed')
})

test('a listed file that does not exist fails, and a file with no executable line passes', async () => {
  const types = 'export type Id = string\n'
  const dir = scratch({ 'types.ts': types, 'types.test.ts': "import { test } from 'bun:test'\nimport './types.ts'\ntest('t', () => {})\n" }, [
    'types.ts',
    'gone.ts',
  ])
  const result = await gate(dir)
  expect(result.code).toBe(1)
  expect(result.out).toMatch(/FAIL\s+0\.0%\s+gone\.ts/)
  expect(result.out).toMatch(/PASS\s+(no lines|100\.0%)\s+types\.ts/)
})

test('a listed file that its own test never loads has no entry in the report and fails', async () => {
  const dir = scratch({ 'add.ts': adder, 'add.test.ts': "import { test } from 'bun:test'\ntest('t', () => {})\n" }, ['add.ts'])
  const result = await gate(dir)
  expect(result.code).toBe(1)
  expect(result.out).toContain('no entry in the coverage report')
})

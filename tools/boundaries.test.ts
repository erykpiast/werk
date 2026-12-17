import { afterEach, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { testRunEnv } from './env.ts'

const CHECK = join(import.meta.dir, 'boundaries.ts')
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A scratch workspace: package files by folder, with the source of each package's index. */
function workspace(packages: Record<string, { pkg: object; src: string }>) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'werk-boundaries-')))
  dirs.push(dir)
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ workspaces: ['core/*', 'ports/*', 'adapters/*', 'nothing/*'] }))
  for (const [folder, { pkg, src }] of Object.entries(packages)) {
    mkdirSync(join(dir, folder, 'src'), { recursive: true })
    mkdirSync(join(dir, folder, 'node_modules'), { recursive: true })
    writeFileSync(join(dir, folder, 'package.json'), JSON.stringify(pkg))
    writeFileSync(join(dir, folder, 'src/index.ts'), src)
    writeFileSync(join(dir, folder, 'node_modules/skip.ts'), "import 'node:fs'")
  }
  return dir
}

async function run(dir: string) {
  const { env, dispose } = testRunEnv()
  const proc = Bun.spawn([process.execPath, CHECK], { cwd: dir, env, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
  dispose()
  return { out, err, code }
}

const ports = { 'ports/store': { pkg: { name: '@w/store-port' }, src: '' } }
const adapters = { 'adapters/file': { pkg: { name: '@w/file', dependencies: { '@w/store-port': '*' } }, src: "import '@w/store-port'" } }

test('a feature that imports an adapter fails the check with a line that names both packages and the rule', async () => {
  const dir = workspace({
    ...ports,
    ...adapters,
    'core/map': { pkg: { name: '@w/map', dependencies: { '@w/file': '*' } }, src: "import '@w/file' // allowed here" },
  })
  const result = await run(dir)
  expect(result.code).toBe(1)
  expect(result.out).toContain('@w/map -> @w/file: Features import ports and the public interfaces of other features, never adapters')
  expect(result.err).toContain('boundaries failed: 1 violation')
})

test('a core module that imports a filesystem interface fails the check', async () => {
  const result = await run(workspace({ 'core/map': { pkg: { name: '@w/map' }, src: "import { readFileSync } from 'node:fs'" } }))
  expect(result.code).toBe(1)
  expect(result.out).toContain('@w/map -> node:fs')
})

test('a package that depends on an experimental package fails the check', async () => {
  const result = await run(
    workspace({
      'core/exp': { pkg: { name: '@w/exp', werk: { experimental: true } }, src: '' },
      'core/user': { pkg: { name: '@w/user', dependencies: { '@w/exp': '*' } }, src: '' },
    }),
  )
  expect(result.code).toBe(1)
  expect(result.out).toContain('@w/user -> @w/exp: No package depends on a package marked experimental')
})

test('a clean workspace passes, and a missing workspace folder is skipped', async () => {
  const result = await run(
    workspace({
      ...ports,
      ...adapters,
      'core/map': { pkg: { name: '@w/map', dependencies: { '@w/store-port': '*' } }, src: "import '@w/store-port'" },
    }),
  )
  expect(result.code).toBe(0)
  expect(result.out).toContain('boundaries ok: 3 packages')
})

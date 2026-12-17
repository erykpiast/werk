import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { portCandidates, wholeNumber } from './net.ts'

const CLI = join(import.meta.dir, 'cli.ts')
const REPO = join(import.meta.dir, '..', '..', '..')

/** A copy of the program's source that a test may edit. Its imports of other packages resolve to the real ones. */
export function appCopy() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'werk-app-')))
  cpSync(join(REPO, 'core', 'program'), join(base, 'core', 'program'), { recursive: true })
  symlinkSync(join(REPO, 'node_modules'), join(base, 'node_modules'))
  return {
    src: join(base, 'core', 'program', 'src'),
    cli: join(base, 'core', 'program', 'src', 'cli.ts'),
    dispose: () => rmSync(base, { recursive: true, force: true }),
  }
}

/** A fresh folder that the harness removes. `git` makes it a git repository. */
export function tmpProject(name = 'proj', options: { git?: boolean } = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'werk-test-')))
  const dir = join(base, name)
  mkdirSync(dir)
  if (options.git) Bun.spawnSync(['git', 'init', '-q'], { cwd: dir })
  return { dir, dispose: () => rmSync(base, { recursive: true, force: true }) }
}

/** Ports from the range this run owns, starting at a random place so parallel tests do not collide. */
export function testPorts(): number[] {
  return portCandidates({
    first: wholeNumber(process.env.WERK_PORT_FIRST),
    last: wholeNumber(process.env.WERK_PORT_LAST),
    start: Math.floor(Math.random() * 1e6),
  })
}

export interface WerkResult {
  out: string
  err: string
  code: number
}

/** Runs the command line as a process, from a folder, with this run's cleaned environment. */
export async function werk(cwd: string, args: string[], env: Record<string, string> = {}): Promise<WerkResult> {
  const proc = Bun.spawn([process.execPath, CLI, ...args], {
    cwd,
    env: { ...process.env, ...env } as Record<string, string>,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
  return { out, err, code }
}

/** Starts `werk serve` in a folder and waits for its first line. Stop it with `stop`. */
export async function serve(cwd: string, args: string[] = [], options: { cli?: string; env?: Record<string, string> } = {}) {
  const proc = Bun.spawn([process.execPath, options.cli ?? CLI, 'serve', ...args], {
    cwd,
    // No test server probes the real provider (#how-test-no-external).
    env: { ...process.env, WERK_PROBE_URL: 'off', ...options.env } as Record<string, string>,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const decoder = new TextDecoder()
  let seen = ''
  const reader = proc.stdout.getReader()
  let url = ''
  while (!url) {
    const { value, done } = await reader.read()
    if (done) throw new Error(`werk serve ended before it served: ${seen}${await new Response(proc.stderr).text()}`)
    seen += decoder.decode(value, { stream: true })
    url = /serving .* at (http:\/\/\S+)/.exec(seen)?.[1] ?? ''
  }
  return {
    url,
    output: () => seen,
    stop: async () => {
      proc.kill('SIGTERM')
      await proc.exited
    },
    proc,
  }
}

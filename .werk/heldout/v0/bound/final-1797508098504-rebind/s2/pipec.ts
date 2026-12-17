// Shared fixture of the pipec group: a served project with a decided subtree, placed tickets, a target repository and a scripted fake agent.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const E = process.env as Record<string, string>
export const ROOT = E.ROOT as string
export const CLI = E.CLI as string
export const SCRATCH = E.SCRATCH as string
export const FAKE_BIN = E.FAKE_BIN as string
export const BASE = E.WERK_BASE as string

export type Step = Record<string, unknown>
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
export class Fail extends Error {}
export const must = (cond: unknown, message: string) => {
  if (!cond) throw new Fail(message)
}
export const log = (...a: unknown[]) => console.log(...a)

export const result = (usd = 0.25): Step => ({ event: { type: 'result', subtype: 'success', is_error: false, total_cost_usd: usd, duration_ms: 10 } })
export const edit = (path: string, content: string): Step => ({ edit: { path, content } })
export const say = (text: string): Step => ({ event: { type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text }] } } })
export const reply = (files: Record<string, string>, usd = 0.25): Step[] => [...Object.entries(files).map(([p, c]) => edit(p, c)), result(usd)]
export const verdict = (item: string, score: number, extra: { gap?: string; decision?: boolean; regression?: boolean } = {}): string =>
  JSON.stringify({ item, score, gap: score < 3 ? 'a gap' : '', ...extra })
export const grade = (...lines: string[]): Step[] => [say(lines.join('\n')), result(0.1)]
export const quiet = (): Step[][] => Array.from({ length: 30 }, () => [say('Nothing to report.'), result(0.1)])
export const finding = (severity: string): string =>
  JSON.stringify({ area: 'design', severity, file: 'a.txt', line: 1, impact: 'it breaks later work', fix: 'change it' })
export const lostConnection = (): Step[] => [
  { event: { type: 'result', subtype: 'error_during_execution', is_error: true, result: 'API Error: Connection error. (ETIMEDOUT)', total_cost_usd: 0 } },
]

const at = '2026-01-01T00:00:00Z'
const decidedCard = (id: string, parent: string) => [
  { type: 'map:node-added', at, actor: 't', id, kind: 'card', title: id, why: 'w', body: '', status: 'open', who: 'me', parent, whyNot: '', url: '', finding: '', noBasis: '', unchallenged: '', obligation: '' },
  { type: 'map:accepted', at, actor: 't', id },
  { type: 'map:kill-added', at, actor: 't', id, form: 'revisit', source: '', metric: '', threshold: '', window: '', minSample: 0, text: '', reason: '', reviewDate: '', fallback: '' },
  { type: 'map:status-set', at, actor: 't', id, status: 'decided' },
]

export const ticketText = (title: string, o: { cites?: string; blockedBy?: string; checks?: string[]; touches?: string } = {}) =>
  `title: ${title}\ncites: ${o.cites ?? 'app'}\nblocked_by: ${o.blockedBy ?? ''}\nstories: 1\ntouches: ${o.touches ?? title.toLowerCase().replaceAll(' ', '-')}\n\n## What to build\n\nBuild ${title}.\n\n## Acceptance criteria\n\n- [ ] ${title} works.\n\n## Checks\n\n${(o.checks ?? ['test']).map((c) => `- \`make ${c}\``).join('\n')}\n`

const git = (cwd: string, ...args: string[]) =>
  Bun.spawnSync(['git', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' }).stdout.toString().trim()

export interface FixtureOptions {
  subtree?: string
  tickets: Record<string, string>
  targets: Record<string, string>
  builders: Step[][]
  graders?: Step[][]
  reviewers?: Step[][]
  /** Other roles of the fake agent: a role name to its replies. */
  roles?: Record<string, Step[][]>
  /** More decided subtrees, each with its tickets (a file name to its text). */
  extraSubtrees?: Record<string, Record<string, string>>
  /** Extra decided cards (id, under the subtree's parent `what`). */
  cards?: string[]
  /** Environment of the server process (and so of its workers). */
  env?: Record<string, string>
  /** Folders put in front of PATH for the server. */
  pathFront?: string[]
}

export async function fixture(o: FixtureOptions) {
  const subtree = o.subtree ?? 'app'
  const dir = join(SCRATCH, 'p')
  mkdirSync(dir, { recursive: true })
  Bun.spawnSync(['cp', '-R', `${BASE}/.`, dir])
  // The map: the decided subtree card, and any other decided card.
  const extra = o.extraSubtrees ?? {}
  const events = [subtree, ...Object.keys(extra), ...(o.cards ?? [])].flatMap((id) => decidedCard(id, 'what'))
  appendFileSync(join(dir, '.werk', 'log.jsonl'), `${events.map((e) => JSON.stringify(e)).join('\n')}\n`)
  const tdir = join(dir, '.werk', 'plan', subtree, 'tickets')
  mkdirSync(tdir, { recursive: true })
  for (const [name, text] of Object.entries(o.tickets)) writeFileSync(join(tdir, name), text)
  writeFileSync(join(dir, '.werk', 'plan', subtree, 'spec.md'), '## User stories\n\n1. As a person, I want it.\n')
  for (const [id, tickets] of Object.entries(extra)) {
    const d = join(dir, '.werk', 'plan', id, 'tickets')
    mkdirSync(d, { recursive: true })
    for (const [name, text] of Object.entries(tickets)) writeFileSync(join(d, name), text)
    writeFileSync(join(dir, '.werk', 'plan', id, 'spec.md'), '## User stories\n\n1. As a person, I want it.\n')
  }
  // The target repository.
  const target = join(SCRATCH, 'target')
  mkdirSync(target)
  git(target, 'init', '-q', '-b', 'main')
  writeFileSync(join(target, 'Makefile'), Object.entries(o.targets).map(([n, r]) => `${n}:\n\t@${r}\n`).join('\n'))
  writeFileSync(join(target, 'README'), 'target\n')
  git(target, 'add', '-A')
  git(target, 'commit', '-q', '-m', 'start')

  const scriptPath = join(SCRATCH, 'script.json')
  const play = (b: { builders?: Step[][]; graders?: Step[][]; reviewers?: Step[][]; extra?: Record<string, Step[][]> }) =>
    writeFileSync(
      scriptPath,
      JSON.stringify({
        roles: {
          builder: { replies: b.builders ?? o.builders },
          grader: { replies: b.graders ?? o.graders ?? Array.from({ length: 30 }, () => grade(verdict('criterion-1', 5), verdict(`card:${subtree}`, 5), verdict('scope', 5))) },
          reviewer: { replies: b.reviewers ?? o.reviewers ?? quiet() },
          'visual-judge': { replies: quiet() },
          ...Object.fromEntries(Object.entries(b.extra ?? {}).map(([k, v]) => [k, { replies: v }])),
        },
      }),
    )
  play({ extra: o.roles })

  const env: Record<string, string> = {
    ...E,
    PATH: `${[...(o.pathFront ?? []), FAKE_BIN].join(':')}:${E.PATH}`,
    WERK_FAKE_SCRIPT: scriptPath,
    WERK_TREE_PORT_FIRST: E.WERK_PORT_FIRST ?? '41000',
    WERK_TREE_PORT_LAST: E.WERK_PORT_LAST ?? '41099',
    WERK_TREE_PORT_SIZE: '10',
    WERK_TREE_PORTS_DIR: join(SCRATCH, 'ports'),
    WERK_MACHINE_LOAD: '0',
    WERK_PROBE_URL: 'off',
    ...(o.env ?? {}),
  }
  const werk = async (args: string[], extra: Record<string, string> = {}) => {
    const proc = Bun.spawn([process.execPath, CLI, ...args], { cwd: dir, env: { ...env, ...extra }, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
    const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
    return { out, err: err.split('\n').filter((l) => !l.includes('Internal error: directory mismatch')).join('\n'), code }
  }
  const serverLog = join(SCRATCH, 'server.log')
  let server: ReturnType<typeof Bun.spawn> | undefined
  let url = ''
  const startServer = async () => {
    writeFileSync(serverLog, '')
    server = Bun.spawn([process.execPath, CLI, 'serve', '--idle-exit-ms', '600000'], {
      cwd: dir,
      env,
      stdin: 'ignore',
      stdout: Bun.file(serverLog),
      stderr: Bun.file(`${serverLog}.err`),
    })
    for (let i = 0; i < 400; i++) {
      const m = /serving .* at (http:\/\/\S+)/.exec(readFileSync(serverLog, 'utf8'))
      if (m) {
        url = m[1] as string
        return
      }
      if (server.exitCode !== null) throw new Fail(`serve exited: ${readFileSync(serverLog, 'utf8')}${existsSync(`${serverLog}.err`) ? readFileSync(`${serverLog}.err`, 'utf8') : ''}`)
      await sleep(50)
    }
    throw new Fail('serve did not start')
  }
  const stopServer = async () => {
    if (!server) return
    server.kill('SIGTERM')
    await server.exited
    server = undefined
  }
  const corePid = (): number | undefined => {
    try {
      return JSON.parse(readFileSync(join(dir, '.werk', 'core.json'), 'utf8')).pid
    } catch {
      return undefined
    }
  }
  /** A crash of the server: the process of the core and the one that started it are killed at once. */
  const crashServer = async () => {
    const core = corePid()
    if (core) try { process.kill(core, 'SIGKILL') } catch {}
    if (server) {
      server.kill('SIGKILL')
      await server.exited
      server = undefined
    }
    for (let i = 0; i < 50 && core; i++) {
      try { process.kill(core, 0) } catch { return }
      await sleep(50)
    }
  }
  const api = async (name: string, body: Record<string, unknown> = {}): Promise<any> => {
    const r = await fetch(`${url}/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const j = (await r.json()) as { ok: boolean; result?: unknown; error?: string }
    if (!j.ok) throw new Fail(`${name}: ${j.error}`)
    return j.result
  }
  const board = () => api('board.list')
  const pipeline = () => api('pipeline.read')
  const until = async <T>(read: () => Promise<T | undefined | false> | T | undefined | false, what: string, ms = 60000): Promise<T> => {
    const deadline = Date.now() + ms
    for (;;) {
      const v = await read()
      if (v) return v as T
      if (Date.now() > deadline) throw new Fail(`timed out waiting for ${what}`)
      await sleep(40)
    }
  }
  const records = (): any[] => {
    const p = `${scriptPath}.launches.jsonl`
    if (!existsSync(p)) return []
    const lines = readFileSync(p, 'utf8').split('\n')
    lines.pop()
    return lines.filter(Boolean).map((l) => JSON.parse(l))
  }
  const prompts = (role: string): string[] => records().filter((r) => r.kind === 'message' && r.role === role).map((r) => r.text ?? '')
  const boardEvents = (): any[] => {
    const p = join(dir, '.werk', 'board.jsonl')
    return existsSync(p) ? readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
  }
  const cleanup = async () => {
    try {
      const b = await board()
      for (const r of b.runs) if (r.pid) for (const sig of ['SIGTERM', 'SIGKILL'] as const) { try { process.kill(-r.pid, sig) } catch {} try { process.kill(r.pid, sig) } catch {} }
    } catch {}
    await stopServer().catch(() => {})
    // A server that was killed leaves its lock behind: stop the core of the project by its pid too.
    try {
      const pid = JSON.parse(readFileSync(join(dir, '.werk', 'core.json'), 'utf8')).pid
      if (pid) process.kill(pid, 'SIGTERM')
    } catch {}
  }
  await startServer()
  const t = await werk(['target', target])
  must(t.code === 0, `werk target failed: ${t.err}${t.out}`)
  for (const id of [subtree, ...Object.keys(extra)]) {
    const placed = await werk(['ticket', 'place', id])
    must(placed.code === 0, `werk ticket place ${id} failed: ${placed.err}${placed.out}`)
  }
  return { dir, subtree, target, tgit: (...a: string[]) => git(target, ...a), env, werk, api, board, pipeline, until, records, prompts, boardEvents, play, scriptPath, startServer, stopServer, crashServer, corePid, cleanup, url: () => url, serverPid: () => server?.pid as number }
}
export type Fx = Awaited<ReturnType<typeof fixture>>

export async function withFx(o: FixtureOptions, body: (fx: Fx) => Promise<void>) {
  const fx = await fixture(o)
  try {
    await body(fx)
  } finally {
    await fx.cleanup()
  }
}

export async function main(cases: Record<string, () => Promise<void>>) {
  const which = process.argv[2] as string
  const run = cases[which]
  if (!run) {
    console.log(`FAIL: no case ${which}`)
    process.exit(2)
  }
  try {
    await run()
    console.log('PASS')
    process.exit(0)
  } catch (e) {
    console.log(`FAIL: ${(e as Error).message}`)
    if (!(e instanceof Fail)) console.log((e as Error).stack)
    process.exit(1)
  }
}

export const E_PORTS = { first: Number(E.WERK_PORT_FIRST ?? 41000), last: Number(E.WERK_PORT_LAST ?? 41099) }

/** A tiny HTTP server on a port of the range that answers any request. Stopping it makes the probe of the model provider fail. */
export function probeServer() {
  let server: ReturnType<typeof Bun.serve> | undefined
  let port = 0
  const start = Math.floor(Math.random() * (E_PORTS.last - E_PORTS.first + 1))
  const count = E_PORTS.last - E_PORTS.first + 1
  for (let i = 0; i < count && !server; i++) {
    port = E_PORTS.first + ((start + i) % count)
    try {
      server = Bun.serve({ port, hostname: '127.0.0.1', fetch: () => new Response('ok') })
    } catch {}
  }
  if (!server) throw new Fail('no free port in the range for the probe target')
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    stop: async () => {
      const s = server
      server = undefined
      await s?.stop(true)
    },
  }
}

/**
 * Stub programs for a busy machine, first on the PATH of the server. `git` fails like a git that cannot fork when the file `git_fail` exists and the call is
 * `commit`; `ps -U <user> -o pid=` lists 3900 processes when the file `ps_full` exists (the limit of processes is 4000 on this machine, so 80 percent is
 * passed). Every other call goes to the real program.
 */
export function busyStubs() {
  const bin = join(SCRATCH, 'stubs')
  const state = join(SCRATCH, 'state')
  mkdirSync(bin, { recursive: true })
  mkdirSync(state, { recursive: true })
  const realGit = Bun.spawnSync(['sh', '-c', 'command -v git']).stdout.toString().trim()
  const realPs = Bun.spawnSync(['sh', '-c', 'command -v ps']).stdout.toString().trim()
  writeFileSync(
    join(bin, 'git'),
    `#!/bin/sh
if [ -f "${state}/git_fail" ]; then
  case " $* " in
    *" commit "*) echo "fatal: cannot fork() for rev-list: Resource temporarily unavailable" >&2; exit 128 ;;
  esac
fi
exec "${realGit}" "$@"
`,
    { mode: 0o755 },
  )
  writeFileSync(
    join(bin, 'ps'),
    `#!/bin/sh
if [ -f "${state}/ps_full" ] && [ "$1" = "-U" ] && [ "$3" = "-o" ] && [ "$4" = "pid=" ] && [ $# -eq 4 ]; then
  i=0; while [ $i -lt 3900 ]; do echo "  $i"; i=$((i + 1)); done
  exit 0
fi
exec "${realPs}" "$@"
`,
    { mode: 0o755 },
  )
  const flag = (name: string, on: boolean) => {
    const f = join(state, name)
    if (on) writeFileSync(f, '')
    else try { rmSync(f) } catch {}
  }
  return { bin, state, flag }
}

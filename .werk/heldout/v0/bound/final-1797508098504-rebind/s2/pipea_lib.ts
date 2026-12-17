// pipea helpers: a project with a decided card, a target repository, tickets and a scripted fake agent, all made with the real command line.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type Step = Record<string, unknown>
const must = (name: string) => process.env[name] ?? (() => { throw new Error(`${name} is not set`) })()
export const CLI = must('PIPEA_CLI')
export const PROJ = must('PIPEA_PROJ')
export const SCRATCH = must('PIPEA_SCRATCH')
export const MARKS = must('PIPEA_MARKS')

export const fail = (message: string): never => {
  console.log(`FAIL: ${message}`)
  process.exit(1)
}
export const check = (ok: unknown, message: string) => {
  if (!ok) fail(message)
}

// ---- steps of the fake agent -------------------------------------------------------------------
export const result = (usd = 0.25): Step => ({ event: { type: 'result', subtype: 'success', is_error: false, total_cost_usd: usd, duration_ms: 10 } })
export const edit = (path: string, content: string): Step => ({ edit: { path, content } })
export const say = (text: string): Step => ({ event: { type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text }] } } })
export const reply = (files: Record<string, string>, usd = 0.25): Step[] => [...Object.entries(files).map(([p, c]) => edit(p, c)), result(usd)]
export const verdict = (item: string, score: number, extra: { gap?: string; decision?: boolean; regression?: boolean } = {}): string =>
  JSON.stringify({ item, score, gap: score < 3 ? 'a gap' : '', ...extra })
export const grade = (...lines: string[]): Step[] => [say(lines.join('\n')), result(0.1)]
export const finding = (severity: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ area: 'design', severity, file: 'a.txt', line: 1, impact: 'it breaks later work', fix: 'change it', ...extra })
export const found = (...lines: string[]): Step[] => [say(lines.join('\n')), result(0.1)]
export const nothing = (): Step[] => [say('Nothing to report.'), result(0.1)]
const many = (make: () => Step[]) => Array.from({ length: 30 }, make)

// ---- tickets -------------------------------------------------------------------------------------
export function ticket(o: { title: string; touches?: string; blockedBy?: string; criteria?: string[]; checks?: string[]; cites?: string }): string {
  const criteria = o.criteria ?? [`${o.title} works.`]
  const checks = o.checks ?? ['test']
  return `title: ${o.title}\ncites: ${o.cites ?? 'app'}\nblocked_by: ${o.blockedBy ?? ''}\nstories: 1\ntouches: ${o.touches ?? o.title.toLowerCase().replaceAll(' ', '-')}\n\n## What to build\n\nBuild ${o.title}.\n\n## Acceptance criteria\n\n${criteria.map((c) => `- [ ] ${c}`).join('\n')}\n\n## Checks\n\n${checks.map((c) => `- \`make ${c}\``).join('\n')}\n`
}

// ---- running the command line ----------------------------------------------------------------------
export interface Out {
  out: string
  err: string
  code: number
}
export async function werk(args: string[], env: Record<string, string | undefined> = {}, cwd = PROJ, timeoutMs = 150000): Promise<Out> {
  const merged: Record<string, string> = {}
  for (const [k, v] of Object.entries({ ...process.env, ...env })) if (v !== undefined) merged[k] = v
  const proc = Bun.spawn([process.execPath, CLI, ...args], { cwd, env: merged, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
  const timer = setTimeout(() => proc.kill(), timeoutMs)
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
  clearTimeout(timer)
  const clean = err.split('\n').filter((l) => !l.includes('Internal error: directory mismatch')).join('\n')
  return { out, err: clean, code }
}
export async function werkOk(args: string[], env: Record<string, string | undefined> = {}): Promise<Out> {
  const r = await werk(args, env)
  if (r.code !== 0) fail(`werk ${args.join(' ')} exited ${r.code}: ${r.err}${r.out}`)
  return r
}
export function git(cwd: string, ...args: string[]): string {
  return Bun.spawnSync(['git', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' }).stdout.toString().trim()
}

export interface Launch {
  kind: 'launch' | 'message' | 'answer' | 'run'
  role: string
  launch: number
  args?: string[]
  env?: Record<string, string>
  code?: number
  text?: string
}

export async function fixture(o: {
  tickets: Record<string, string>
  /** Makefile targets and their recipes (a recipe is one shell line; write `$$` for a shell `$`). */
  targets: Record<string, string>
  builders?: Step[][]
  graders?: Step[][]
  reviewers?: Step[][]
  judges?: Step[][]
  binders?: Step[][]
  authors?: Step[][]
  unplaced?: boolean
}) {
  // The core starts with the first command and keeps the environment it started with.
  process.env.WERK_FAKE_SCRIPT = join(SCRATCH, 'script.json')
  // A decided card `app` under `what`, made with verbs only (the person is --actor you).
  const ok = async (...args: string[]) => werkOk([...args, '--actor', 'you'])
  await ok('add', 'app', '--title', 'Title of app', '--why', 'Why of app', '--parent', 'what', '--status', 'open', '--who', 'you')
  await ok('add', 'app-opt', '--kind', 'option', '--title', 'Option of app', '--why_not', 'Why not of app')
  await ok('link', 'app-opt', 'app', '--type', 'alternative_to')
  await ok('kill', 'app', '--form', 'revisit', '--text', 'revisit at any time')
  await ok('status', 'app', 'decided')
  await ok('accept', 'app')

  const scriptPath = join(SCRATCH, 'script.json')
  const play = (roles: Record<string, Step[][] | undefined>) =>
    writeFileSync(scriptPath, JSON.stringify({ roles: Object.fromEntries(Object.entries(roles).filter(([, v]) => v).map(([k, v]) => [k, { replies: v }])) }))
  const passAll = () => grade(verdict('criterion-1', 5), verdict('card:app', 5), verdict('scope', 5))
  play({
    builder: o.builders ?? [],
    grader: o.graders ?? many(passAll),
    reviewer: o.reviewers ?? many(nothing),
    'visual-judge': o.judges ?? many(nothing),
    ...(o.binders ? { binder: o.binders } : {}),
    ...(o.authors ? { 'step-author': o.authors } : {}),
  })

  // The tickets and the spec of the subtree, in the map folder.
  const planDir = join(PROJ, '.werk', 'plan', 'app')
  mkdirSync(join(planDir, 'tickets'), { recursive: true })
  for (const [name, text] of Object.entries(o.tickets)) writeFileSync(join(planDir, 'tickets', name), text)
  writeFileSync(join(planDir, 'spec.md'), '## User stories\n\n1. As a person, I want it.\n')

  // The target repository, on main, with a Makefile.
  const target = join(SCRATCH, 'target')
  mkdirSync(target)
  git(target, 'init', '-q', '-b', 'main')
  writeFileSync(join(target, 'Makefile'), Object.entries(o.targets).map(([n, r]) => `${n}:\n\t@${r}\n`).join('\n'))
  writeFileSync(join(target, 'README'), 'target\n')
  git(target, 'add', '-A')
  git(target, 'commit', '-q', '-m', 'start')
  await werkOk(['target', target])
  if (!o.unplaced) await werkOk(['ticket', 'place', 'app'])

  const records = (): Launch[] => {
    const p = `${scriptPath}.launches.jsonl`
    return existsSync(p) ? readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Launch) : []
  }
  const prompts = (role: string) => records().filter((r) => r.kind === 'message' && r.role === role).map((r) => r.text ?? '')
  const launches = (role: string) => records().filter((r) => r.kind === 'launch' && r.role === role)
  const url = () => {
    const lock = JSON.parse(readFileSync(join(PROJ, '.werk', 'core.json'), 'utf8')) as { port: number }
    return `http://127.0.0.1:${lock.port}`
  }
  const api = async (name: string, body: unknown = {}): Promise<any> => {
    const r = await fetch(`${url()}/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const e = (await r.json()) as { ok: boolean; result?: unknown; error?: string }
    if (!e.ok) throw new Error(`api ${name}: ${e.error}`)
    return e.result
  }
  const pipeline = async (): Promise<{ steps: any[] }> => api('pipeline.read')
  const board = async (): Promise<any> => api('board.list')
  const checksDir = join(PROJ, '.werk', 'checks')
  const checkOutputs = (): Record<string, string> =>
    existsSync(checksDir) ? Object.fromEntries(readdirSync(checksDir).map((n) => [n, readFileSync(join(checksDir, n), 'utf8')])) : {}
  const logLines = () => readFileSync(join(PROJ, '.werk', 'log.jsonl'), 'utf8').split('\n').filter(Boolean).length
  return { scriptPath, play, records, prompts, launches, api, pipeline, board, checkOutputs, checksDir, target, logLines, passAll }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
export const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** The events of the pipeline log of the map, in order. */
export const pipelineEvents = (): any[] =>
  readFileSync(join(PROJ, '.werk', 'pipeline.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
/** The ids of the steps of the pipeline log, in the order they started. */
export const startedSteps = (): { step: string; kind: string }[] =>
  pipelineEvents().filter((e) => e.type === 'pipeline:started').map((e) => ({ step: e.step as string, kind: e.kind as string }))

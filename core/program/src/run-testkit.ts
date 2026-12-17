import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BoardView } from '@werk/board'
import type { Script, Step } from '@werk/fake-agent'
import { createFileStore } from '@werk/store-file'
import { mapPaths, planPaths } from './mapfolder.ts'
import { serve, tmpProject, werk } from './testkit.ts'
import { call } from './wire-client.ts'

const at = '2026-01-01T00:00:00Z'

/** The events of a real decided card: added, accepted, a kill criterion, then decided. */
const decidedCard = (id: string, parent: string) => [
  {
    type: 'map:node-added',
    at,
    actor: 't',
    id,
    kind: 'card',
    title: id,
    why: 'w',
    body: '',
    status: 'open',
    who: 'me',
    parent,
    whyNot: '',
    url: '',
    finding: '',
    noBasis: '',
    unchallenged: '',
    obligation: '',
  },
  { type: 'map:accepted', at, actor: 't', id },
  {
    type: 'map:kill-added',
    at,
    actor: 't',
    id,
    form: 'revisit',
    source: '',
    metric: '',
    threshold: '',
    window: '',
    minSample: 0,
    text: '',
    reason: '',
    reviewDate: '',
    fallback: '',
  },
  { type: 'map:status-set', at, actor: 't', id, status: 'decided' },
]

export const ticketText = (title: string, blockedBy = '', checks = ['test']) =>
  `title: ${title}\ncites: app\nblocked_by: ${blockedBy}\nstories: 1\ntouches: ${title.toLowerCase().replaceAll(' ', '-')}\n\n## What to build\n\nBuild ${title}.\n\n## Acceptance criteria\n\n- [ ] ${title} works.\n\n## Checks\n\n${checks.map((c) => `- \`make ${c}\``).join('\n')}\n`

export const result = (usd = 0.25): Step => ({ event: { type: 'result', subtype: 'success', is_error: false, total_cost_usd: usd, duration_ms: 10 } })
export const edit = (path: string, content: string): Step => ({ edit: { path, content } })
/** A finished text block of the agent, as the harness reads it. */
export const say = (text: string): Step => ({ event: { type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text }] } } })
/** One grader verdict line. */
export const verdict = (item: string, score: number, extra: { gap?: string; decision?: boolean; regression?: boolean } = {}): string =>
  JSON.stringify({ item, score, gap: score < 3 ? 'a gap' : '', ...extra })
/** One grader reply for one launch: the verdict lines, then the end of its turn. */
export const grade = (...lines: string[]): Step[] => [say(lines.join('\n')), result(0.1)]
/** The items of a ticket that `ticketText` writes, all passed. */
export const PASS_ALL = [verdict('criterion-1', 5), verdict('card:app', 5), verdict('scope', 5)]
/** A grader that passes every item on each of its first launches. */
const passing = (): Step[][] => Array.from({ length: 30 }, () => grade(...PASS_ALL))

/** A reviewer or visual judge that finds nothing, on each of its first launches. */
const quiet = (): Step[][] => Array.from({ length: 30 }, () => [say('Nothing to report.'), result(0.1)])
/** One finding line of a reviewer or visual judge. */
export const finding = (severity: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ area: 'design', severity, file: 'a.txt', line: 1, impact: 'it breaks later work', fix: 'change it', ...extra })

/** One builder reply for one launch: the files it writes, then the end of its turn. */
export const reply = (files: Record<string, string>, usd = 0.25): Step[] => [
  ...Object.entries(files).map(([path, content]) => edit(path, content)),
  result(usd),
]

const git = (cwd: string, ...args: string[]) =>
  Bun.spawnSync(['git', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, stdout: 'pipe', stderr: 'pipe' })
    .stdout.toString()
    .trim()

/** A target repository on `main` with a Makefile whose targets are the given recipes, and one commit. */
export function targetRepo(parent: string, targets: Record<string, string>) {
  const dir = join(parent, 'target')
  mkdirSync(dir)
  git(dir, 'init', '-q', '-b', 'main')
  writeFileSync(
    join(dir, 'Makefile'),
    `${Object.entries(targets)
      .map(([name, recipe]) => `${name}:\n\t@${recipe}\n`)
      .join('\n')}`,
  )
  writeFileSync(join(dir, 'README'), 'target\n')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'start')
  return { dir, git: (...args: string[]) => git(dir, ...args) }
}

/**
 * A served project with a decided subtree `app`, its tickets placed, a target repository and a scripted builder.
 * `tickets` maps a file name to its text; `script` is the builder's replies, one for each launch.
 */
export async function runProject(options: {
  tickets: Record<string, string>
  targets: Record<string, string>
  replies: Step[][]
  /** The grader's replies, one for each launch. Omitted means a grader that passes every item. */
  graders?: Step[][]
  /** The reviewer's replies, one for each launch. Omitted means a reviewer that finds nothing. */
  reviewers?: Step[][]
  /** The visual judge's replies, one for each launch. Omitted means a judge that finds nothing. */
  judges?: Step[][]
  /** The step author's replies, one for each launch. Omitted means no step author is scripted, and the author's launch fails. */
  authors?: Step[][]
  /** The binder's replies, one for each launch. Omitted means no binder is scripted. */
  binders?: Step[][]
  /** The arbiter's replies, one for each launch. Omitted means no arbiter is scripted, and its launch fails. */
  arbiters?: Step[][]
  /** The run review's replies, one for each launch. Omitted means no run review is scripted, and its launch fails. */
  runReviews?: Step[][]
  /** Leaves the ticket folder unplaced, so that a Build press places it. */
  unplaced?: boolean
  env?: Record<string, string>
}) {
  const cleanups: (() => void | Promise<void>)[] = []
  const p = tmpProject('proj')
  cleanups.push(p.dispose)
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'werk-run-')))
  cleanups.push(() => rmSync(scratch, { recursive: true, force: true }))
  const scriptPath = join(scratch, 'script.json')
  const play = (replies: Step[][], graders: Step[][] = options.graders ?? passing()) =>
    writeFileSync(
      scriptPath,
      JSON.stringify({
        roles: {
          builder: { replies },
          grader: { replies: graders },
          reviewer: { replies: options.reviewers ?? quiet() },
          'visual-judge': { replies: options.judges ?? quiet() },
          ...(options.authors ? { 'step-author': { replies: options.authors } } : {}),
          ...(options.binders ? { binder: { replies: options.binders } } : {}),
          ...(options.arbiters ? { arbiter: { replies: options.arbiters } } : {}),
          ...(options.runReviews ? { 'run-review': { replies: options.runReviews } } : {}),
        },
      } satisfies Script),
    )
  play(options.replies)

  // The ranges of the trees come from the range this test run owns, and their records sit in the test's own folder (#build-tree-ports).
  const ports = {
    WERK_TREE_PORT_FIRST: process.env.WERK_PORT_FIRST ?? '41000',
    WERK_TREE_PORT_LAST: process.env.WERK_PORT_LAST ?? '41099',
    WERK_TREE_PORT_SIZE: '10',
    WERK_TREE_PORTS_DIR: join(scratch, 'ports'),
    // A run waits for a healthy machine by the load that the test says, never by the load of the machine the tests run on (#build-machine-healthy).
    WERK_MACHINE_LOAD: '0',
  }
  const server = await serve(p.dir, [], { env: { WERK_FAKE_SCRIPT: scriptPath, ...ports, ...options.env } })
  cleanups.push(server.stop)
  await createFileStore(mapPaths(p.dir).log).append(decidedCard('app', 'what') as never)
  const paths = planPaths(p.dir, 'app')
  mkdirSync(paths.tickets, { recursive: true })
  for (const [name, text] of Object.entries(options.tickets)) writeFileSync(join(paths.tickets, name), text)
  writeFileSync(paths.spec, '## User stories\n\n1. As a person, I want it.\n')

  const target = targetRepo(p.dir.replace(/\/proj$/, ''), options.targets)
  const env = { WERK_FAKE_SCRIPT: scriptPath, ...ports }
  const run = (args: string[], extra: Record<string, string> = {}) => werk(p.dir, args, { ...env, ...extra })
  expectOk(await run(['target', target.dir]), 'target')
  if (!options.unplaced) expectOk(await run(['ticket', 'place', 'app']), 'place')

  const board = (): Promise<BoardView> => call(server.url, 'board.list', {})
  const until = async <T>(read: () => Promise<T | undefined | false>, what: string, ms = 12000): Promise<T> => {
    const deadline = Date.now() + ms
    for (;;) {
      const value = await read()
      if (value) return value
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
      await Bun.sleep(25)
    }
  }
  return {
    dir: p.dir,
    portsDir: ports.WERK_TREE_PORTS_DIR,
    url: server.url,
    target,
    board,
    until,
    run,
    play,
    scriptPath,
    cleanup: async () => {
      for (const c of cleanups.splice(0).reverse()) await c()
    },
  }
}

function expectOk(result: { code: number; out: string; err: string }, what: string) {
  if (result.code !== 0) throw new Error(`${what} failed: ${result.err}${result.out}`)
}

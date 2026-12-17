import { test as base } from '@playwright/test'
import { spawn } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import type { Step } from '@werk/fake-agent'
import { join } from 'node:path'

const REPO = join(import.meta.dirname, '..', '..')
export const AT = '2026-01-01T00:00:00Z'

/** The longest texts of the fixture project: a title and a reason that do not fit one line of a narrow pane. */
export const WHAT_TITLE =
  'What the fixture shop does, written as one very long title that has to be cut with an ellipsis and never spill out of its box'
export const HOW_TITLE = 'How the fixture shop is built, with an equally long title that only fits the pane when the label is truncated'
export const LONG_CARD_TITLE = 'A card whose title is far too long for any breadcrumb or tile in a pane of the smallest width that the layout allows'
const WHAT_WHY =
  'The shop sells **one thing** and takes **payment** at the door. It keeps `an-extremely-long-unbroken-code-token-that-must-wrap-inside-its-box-and-never-push-the-column-wider` and a reference to #how.'
const HOW_WHY =
  'The shop is built in **small steps**, each one checked before the next. This paragraph is prose, so it wraps onto more lines when the column is narrow.'

type Fields = Record<string, unknown>
export const added = (id: string, title: string, parent: string, fields: Fields = {}) => ({
  type: 'map:node-added',
  at: AT,
  actor: 'fixture',
  id,
  kind: 'card',
  title,
  why: '',
  body: '',
  status: 'open',
  who: null,
  parent,
  whyNot: '',
  url: '',
  finding: '',
  noBasis: '',
  unchallenged: '',
  obligation: '',
  ...fields,
})
export const accepted = (id: string) => ({ type: 'map:accepted', at: AT, actor: 'fixture', id })

/** A copy of the fixture project: a map whose two top cards have long words, a few real cards under them, and one proposed card. */
export function writeFixtureProject(dir: string): void {
  writeProject(dir, [
    { type: 'map:root-added', at: AT, actor: 'fixture', id: 'what', title: WHAT_TITLE, why: WHAT_WHY },
    { type: 'map:root-added', at: AT, actor: 'fixture', id: 'how', title: HOW_TITLE, why: HOW_WHY },
    added('checkout-retry', 'Checkout retries a failed payment twice', 'what', { why: 'A payment that fails is tried again, twice.' }),
    accepted('checkout-retry'),
    added('long-card', LONG_CARD_TITLE, 'checkout-retry', { why: 'A card with a long title.', status: 'proto' }),
    accepted('long-card'),
    added('deep-card', 'A card four levels deep', 'long-card', { why: 'A card at the bottom of a deep path.' }),
    accepted('deep-card'),
    added('ghost-card', 'A proposed card that nobody accepted', 'what'),
  ])
}

/** Writes a project whose map log holds the given events, one per line. */
export function writeProject(dir: string, events: Fields[]): void {
  mkdirSync(join(dir, '.werk'), { recursive: true })
  writeFileSync(join(dir, '.werk', '.gitignore'), '*\n!.gitignore\n!log.jsonl\n!pipeline.jsonl\n')
  appendFileSync(join(dir, '.werk', 'log.jsonl'), `${events.map((event) => JSON.stringify(event)).join('\n')}\n`)
}

/** The folder of the screenshots: the one that the setting names, or the usual folder (#pipe-visual-shots). */
export const shotsDir = () => process.env.WERK_SHOTS_DIR ?? join(REPO, 'e2e-shots')

export interface Werk {
  /** The address of the server, such as http://127.0.0.1:41300. */
  url: string
  dir: string
}

/** Starts a real werk server on a copy of the fixture project. The environment is the cleaned one of the run, with the fake agent first on the search list. */
export async function startWerk(
  write: (dir: string) => void = writeFixtureProject,
  again?: { dir: string; port: number },
  extraEnv: Record<string, string> = {},
): Promise<{ werk: Werk; stop: () => Promise<void>; halt: () => Promise<void> }> {
  const base = again ? '' : realpathSync(mkdtempSync(join(tmpdir(), 'werk-e2e-')))
  const dir = again?.dir ?? join(base, 'fixture-shop-with-a-folder-name-that-is-long')
  if (!again) {
    mkdirSync(dir)
    write(dir)
  }
  const port = again ? ['--port', String(again.port)] : []
  const proc = spawn('bun', [join(REPO, 'core', 'program', 'src', 'cli.ts'), 'serve', '--idle-exit-ms', '600000', ...port], {
    cwd: dir,
    env: { ...process.env, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let seen = ''
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`werk did not start in 30 seconds:\n${seen}`)), 30_000)
    const onData = (chunk: Buffer) => {
      seen += chunk.toString()
      const found = /werk serving .+ at (http:\/\/\S+)/.exec(seen)?.[1]
      if (found) {
        clearTimeout(timer)
        resolve(found)
      }
    }
    proc.stdout.on('data', onData)
    proc.stderr.on('data', (chunk: Buffer) => {
      seen += chunk.toString()
    })
    proc.on('exit', (code) => reject(new Error(`werk exited with ${code} before it served:\n${seen}`)))
  })
  proc.removeAllListeners('exit')
  const halt = async () => {
    const exited = new Promise<void>((resolve) => proc.once('exit', () => resolve()))
    proc.kill('SIGTERM')
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))])
    proc.kill('SIGKILL')
  }
  return {
    werk: { url, dir },
    halt,
    stop: async () => {
      await halt()
      if (base) rmSync(base, { recursive: true, force: true })
    },
  }
}

/** A server of its own for one test, with the fake agent playing the replies that the test writes. */
export interface ChatWerk extends Werk {
  /** Writes the replies of the chat role: one list of steps for each message. It must run before the first message. */
  play: (...replies: Step[][]) => void
  /** Stops the server, so that the next call from the page cannot reach it. */
  stop: () => Promise<void>
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(-100)

/** Every browser test gets a real server on a copy of the fixture, and a screenshot of its page when it ends. */
export const test = base.extend<{ evidence: undefined; chatWerk: ChatWerk }, { werk: Werk }>({
  werk: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixtures that a function needs from its first parameter, which must be an object pattern.
    async ({}, use) => {
      const started = await startWerk()
      await use(started.werk)
      await started.stop()
    },
    { scope: 'worker' },
  ],
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixtures that a function needs from its first parameter, which must be an object pattern.
  chatWerk: async ({}, use) => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'werk-e2e-script-')))
    const scriptPath = join(base, 'script.json')
    const started = await startWerk(writeFixtureProject, undefined, { WERK_FAKE_SCRIPT: scriptPath })
    let stopped = false
    const stop = async () => {
      if (stopped) return
      stopped = true
      await started.stop()
    }
    await use({
      ...started.werk,
      play: (...replies) => writeFileSync(scriptPath, JSON.stringify({ roles: { chat: { replies } } })),
      stop,
    })
    await stop()
    rmSync(base, { recursive: true, force: true })
  },
  evidence: [
    async ({ page }, use, testInfo) => {
      await use(undefined)
      if (page.isClosed()) return
      mkdirSync(shotsDir(), { recursive: true })
      await page.screenshot({ path: join(shotsDir(), `${slug(testInfo.titlePath.slice(1).join(' '))}.png`) })
    },
    { auto: true },
  ],
})

/** An extra screenshot of a named state, beside the one that every test keeps. */
export async function shoot(page: import('@playwright/test').Page, name: string): Promise<void> {
  mkdirSync(shotsDir(), { recursive: true })
  await page.screenshot({ path: join(shotsDir(), `${slug(name)}.png`) })
}

export { expect } from '@playwright/test'

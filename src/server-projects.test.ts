// #proj-many behaviours through a real `werk serve`: one server, several projects, each
// with its own map and its own agents. No WERK_LOG here: each project finds its own map.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { scratchDir, tokenHeaders, waitFor } from './test/harness.ts'
import { testPort } from './test/test-ports.ts'

// #build-tree-ports: 4944 unless the tree has a range.
const PORT = testPort(3)
const url = `http://localhost:${PORT}`
const CLI = join(import.meta.dir, 'cli.ts')
let dir: string
let env: Record<string, string | undefined>
let proc: import('bun').Subprocess
let out = ''
let auth: Record<string, string> = {}

function folder(name: string, git = true): string {
  const root = join(dir, name)
  mkdirSync(root, { recursive: true })
  if (git) Bun.spawnSync(['git', 'init', '-q'], { cwd: root })
  return root
}

const post = async (path: string, body: unknown) => {
  const r = await fetch(url + path, { method: 'POST', headers: auth, body: JSON.stringify(body) })
  return { status: r.status, body: await r.json() }
}
const listed = async () =>
  (await (await fetch(`${url}/api/projects`)).json()).projects as Array<{ name: string; root: string; running: string[] }>
const titles = async (name: string) =>
  (await (await fetch(`${url}/p/${name}/api/graph`)).json()).nodes.map((n: { title: string }) => n.title)
const werk = (cwd: string, ...args: string[]) => Bun.spawnSync(['bun', CLI, ...args], { cwd, env })

beforeAll(async () => {
  dir = scratchDir('werk-projects-serve-')
  env = { ...process.env, WERK_CONFIG_DIR: join(dir, 'config'), FAKE_CLAUDE_MODE: 'hang', FAKE_CLAUDE_LOG: join(dir, 'fake.jsonl') }
  delete env.WERK_LOG
  delete env.WERK_BOARD
  delete env.WERK_PIPELINE
  proc = Bun.spawn(['bun', CLI, 'serve', '--port', String(PORT)], { cwd: folder('alpha'), env, stdout: 'pipe', stderr: 'pipe' })
  for (const stream of [proc.stdout, proc.stderr] as ReadableStream<Uint8Array>[]) {
    void (async () => {
      for await (const chunk of stream) out += new TextDecoder().decode(chunk)
    })()
  }
  await waitFor(() => out.includes(`werk map on ${url}`) || proc.exitCode !== null, 'the server to listen', 10000)
  auth = await tokenHeaders(url)
})

afterAll(async () => {
  proc.kill('SIGTERM')
  await proc.exited
})

describe('projects in one server', () => {
  test('the folder werk starts in is on the list at once', async () => {
    expect((await listed()).map((p) => p.name)).toEqual(['alpha'])
  })

  test('two projects keep their own maps', async () => {
    const beta = folder('beta')
    expect((await post('/api/projects/add', { root: beta })).body.ok).toBe(true)
    werk(join(dir, 'alpha'), 'add', 'root', '--title', 'Alpha', '--no-basis')
    werk(beta, 'add', 'root', '--title', 'Beta', '--no-basis')
    expect(await titles('alpha')).toEqual(['Alpha'])
    expect(await titles('beta')).toEqual(['Beta'])
  })

  test('an unknown project has no /api, and its page still loads to say so', async () => {
    expect((await fetch(`${url}/p/nope/api/graph`)).status).toBe(404)
    expect(await (await fetch(`${url}/p/nope/map`)).text()).toContain('<html')
  })

  test('a folder with no git repository is added only after the person agrees to git init', async () => {
    const plain = folder('plain', false)
    const refused = await post('/api/projects/add', { root: plain })
    expect(refused.status).toBe(409)
    expect(refused.body.needsGit).toBe(true)
    expect(existsSync(join(plain, '.werk'))).toBe(false)
    expect((await post('/api/projects/add', { root: plain, init: true })).body.ok).toBe(true)
    expect(existsSync(join(plain, '.git'))).toBe(true)
  })

  test('remove names a running turn, and stops it and removes the project only when confirmed', async () => {
    const gamma = folder('gamma')
    await post('/api/projects/add', { root: gamma })
    expect((await post('/p/gamma/api/chat', { text: 'hello', card: 'root' })).status).toBe(200)
    for (let i = 0; !(await listed()).find((p) => p.name === 'gamma')?.running.length; i++) {
      if (i > 100) throw new Error('timed out waiting for the turn to run')
      await Bun.sleep(50)
    }
    const asked = await post('/api/projects/remove', { name: 'gamma' })
    expect(asked.status).toBe(409)
    expect(asked.body.running).toEqual(['main'])
    expect((await listed()).map((p) => p.name)).toContain('gamma')
    expect((await post('/api/projects/remove', { name: 'gamma', force: true })).body.ok).toBe(true)
    expect((await listed()).map((p) => p.name)).not.toContain('gamma')
    expect(existsSync(join(gamma, '.werk'))).toBe(true)
  })

  // #map-local-ignore: a map that an earlier add left with no ignore file holds nothing back
  // from git. The lock holds the server's token, so the open writes the file first.
  test('a map with no ignore file gets one before its lock is written, and a project that ignores the lock itself does not', async () => {
    const old = folder('old')
    const own = folder('own')
    for (const root of [old, own]) {
      mkdirSync(join(root, '.werk'), { recursive: true })
      writeFileSync(join(root, '.werk', 'log.jsonl'), '')
    }
    writeFileSync(join(own, '.gitignore'), '.werk/serve.lock\n')
    for (const [name, root] of [
      ['old', old],
      ['own', own],
    ]) {
      await post('/api/projects/add', { root })
      expect((await fetch(`${url}/p/${name}/api/graph`)).status).toBe(200)
      expect(existsSync(join(root, '.werk', 'serve.lock'))).toBe(true)
      expect(Bun.spawnSync(['git', 'check-ignore', '-q', '.werk/serve.lock'], { cwd: root }).exitCode).toBe(0)
    }
    expect(existsSync(join(old, '.werk', '.gitignore'))).toBe(true)
    expect(existsSync(join(own, '.werk', '.gitignore'))).toBe(false)
  })

  // #proj-serve-trust: a GET carries no token. It opens a project, and starts no agent in it:
  // not for a queued map request, and not for a build that died.
  test('a GET starts nothing that waits in a project; a request with the token does', async () => {
    const waiting = folder('waiting')
    mkdirSync(join(waiting, '.werk'), { recursive: true })
    const at = '2026-12-26T10:00:00.000Z'
    const lines = (file: string, events: object[]) =>
      writeFileSync(join(waiting, '.werk', file), events.map((e) => `${JSON.stringify(e)}\n`).join(''))
    const event = (seq: number, type: string, payload: object) => ({ seq, at, actor: 'agent', type, payload })
    lines('map-requests.jsonl', [{ type: 'request', id: 'r1', at, brief: 'Retries are three', convo: 'assistant' }])
    lines('board.jsonl', [
      event(1, 'ticket.planned', { id: 'r/01', run: 'r', file: '.werk/tickets/r/01.md', title: 'T', blockedBy: [] }),
      event(2, 'ticket.moved', { id: 'r/01', to: 'building' }),
      event(3, 'ticket.build.started', { id: 'r/01', loopRun: 'x', pid: 999_999 }),
    ])
    const read = (file: string) => readFileSync(join(waiting, '.werk', file), 'utf8')
    await post('/api/projects/add', { root: waiting })

    for (const path of ['graph', 'board', 'convos', 'chat/history?convo=assistant', 'ask/open']) {
      expect((await fetch(`${url}/p/waiting/api/${path}`)).status).toBe(200)
    }
    await Bun.sleep(1500)
    expect(read('map-requests.jsonl')).not.toContain('"started"')
    expect(read('board.jsonl')).not.toContain('ticket.build.ended')

    expect((await post('/p/waiting/api/open', {})).status).toBe(200)
    await waitFor(() => read('map-requests.jsonl').includes('"started"'), 'the queued request to start')
    expect(read('board.jsonl')).toContain('"result":"died"')
    expect((await post('/api/projects/remove', { name: 'waiting', force: true })).body.ok).toBe(true)
  })

  test('starting werk in another folder while werk runs adds that folder to it, and exits', async () => {
    const delta = folder('delta')
    const r = Bun.spawnSync(['bun', CLI, 'serve', '--port', String(PORT)], { cwd: delta, env })
    expect(r.exitCode).toBe(0)
    expect(r.stdout.toString()).toContain(`${url}/p/delta/map`)
    expect((await listed()).map((p) => p.name)).toContain('delta')
  })
})

// server.ts behaviours from #werk-test-behaviours-server. Each runs against a real
// `werk serve` process on a scratch .werk, through real HTTP, with the fake claude on PATH.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { basename, join } from 'node:path'
import { launches, scratchDir, serveScratch, waitFor, type Served } from './test/harness.ts'
import { testPort } from './test/test-ports.ts'

// #build-tree-ports: the ports come from the tree's range when it has one.
const PORT = testPort(1)

let s: Served

beforeAll(async () => {
  s = await serveScratch(PORT)
})

afterAll(async () => {
  await s?.stop()
})

const post = (path: string, body: unknown, type = 'application/json') =>
  fetch(s.url + path, {
    method: 'POST',
    headers: { 'content-type': type, ...s.auth },
    body: typeof body === 'string' ? body : body instanceof Uint8Array ? new Blob([body as Uint8Array<ArrayBuffer>]) : JSON.stringify(body),
  })

/** GET with the path sent exactly as written — fetch would normalise `..` away first. */
const raw = (path: string) =>
  new Promise<{ status: number; body: string; location?: string }>((resolve, reject) => {
    const req = request({ host: 'localhost', port: PORT, path, method: 'GET' }, (res) => {
      let body = ''
      res.on('data', (c) => (body += c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body, location: res.headers.location }))
    })
    req.on('error', reject)
    req.end()
  })

/** Every event on /api/live from now on, parsed. */
async function listen() {
  const events: Array<{ event: string; data: any }> = []
  const ctrl = new AbortController()
  const res = await fetch(s.url + '/api/live', { signal: ctrl.signal })
  const reader = res.body!.getReader()
  let buf = ''
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) return
        buf += new TextDecoder().decode(value)
        for (let at = buf.indexOf('\n\n'); at >= 0; at = buf.indexOf('\n\n')) {
          const frame = buf.slice(0, at)
          buf = buf.slice(at + 2)
          const event = /^event: (.*)$/m.exec(frame)?.[1]
          const data = /^data: (.*)$/m.exec(frame)?.[1]
          if (event && data) events.push({ event, data: JSON.parse(data) })
        }
      }
    } catch {}
  })()
  return { events, close: () => ctrl.abort() }
}

describe('server.ts', () => {
  test('1. a second server on the same .werk refuses to start', async () => {
    const second = await serveScratch(testPort(2), { dir: s.dir, wait: false, env: { WERK_LOCK_WAIT_MS: '400' } })
    const code = await second.proc.exited
    expect(code).toBe(1)
    expect(second.out()).toContain(`another werk is already serving this repository on port ${PORT}`)
    // The first one is untouched.
    expect((await fetch(s.url + '/api/graph')).status).toBe(200)
  })

  test('1a. the lock is serve.lock and holds the real port once the server listens (#proj-locks)', async () => {
    const lock = JSON.parse(readFileSync(join(s.werk, 'serve.lock'), 'utf8'))
    // The CLI re-runs itself in a child, so the lock holds the child's pid.
    expect(lock.pid).toBeGreaterThan(0)
    expect(lock.port).toBe(PORT)
  })

  test('1b. a lock with port 0 and a live holder refuses, and the message says the port is not known (#proj-locks)', async () => {
    const dir = scratchDir('werk-lock-')
    mkdirSync(join(dir, '.werk'), { recursive: true })
    writeFileSync(join(dir, '.werk', 'serve.lock'), JSON.stringify({ pid: process.pid, port: 0 }))
    const started = Date.now()
    const second = await serveScratch(testPort(3), { dir, wait: false, env: { WERK_LOCK_WAIT_MS: '400' } })
    expect(await second.proc.exited).toBe(1)
    expect(second.out()).toContain('on port not known yet')
    expect(Date.now() - started).toBeLessThan(4000)
  })

  test('1c. a start waits for a live holder that exits, then takes the lock (#proj-locks)', async () => {
    const dir = scratchDir('werk-lock-')
    mkdirSync(join(dir, '.werk'), { recursive: true })
    const holder = Bun.spawn(['sleep', '1'])
    writeFileSync(join(dir, '.werk', 'serve.lock'), JSON.stringify({ pid: holder.pid, port: 1 }))
    const second = await serveScratch(testPort(4), { dir, env: { WERK_LOCK_WAIT_MS: '4000' } })
    try {
      expect(second.out()).toContain(`waiting for pid ${holder.pid}`)
      const lock = JSON.parse(readFileSync(join(dir, '.werk', 'serve.lock'), 'utf8'))
      expect(lock.pid).not.toBe(holder.pid)
      expect(lock.port).toBe(testPort(4))
    } finally {
      await second.stop()
    }
  })

  test('1d. the ✓ in the map records no session tag, even when the server started with one in its environment (#agents-cli-args)', async () => {
    const dir = scratchDir('werk-session-')
    const log = join(dir, '.werk', 'log.jsonl')
    Bun.spawnSync(['git', 'init', '-q'], { cwd: dir })
    const seed = Bun.spawnSync(['bun', join(import.meta.dir, 'cli.ts'), 'add', 'g', '--title', 'G'], {
      cwd: dir,
      env: { ...process.env, WERK_LOG: log, WERK_SESSION: '' },
    })
    expect(seed.exitCode).toBe(0)
    const tagged = await serveScratch(testPort(5), { dir, env: { WERK_SESSION: 'card-review:r1:abc' } })
    try {
      const res = await fetch(tagged.url + '/api/change/accept', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...tagged.auth },
        body: JSON.stringify({ id: 'g' }),
      })
      expect(res.status).toBe(200)
      const events = readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l))
      const accepted = events.filter((e) => e.type === 'change.accepted')
      expect(accepted).toHaveLength(1)
      expect(accepted[0]).toMatchObject({ actor: 'you' })
      expect(accepted[0].session).toBeUndefined()
    } finally {
      await tagged.stop()
    }
  })

  test('1f. the ✓ answers with the proposals it took and the ones still waiting, each with the conversation that proposed it (#chat-proposer-told)', async () => {
    const dir = scratchDir('werk-proposers-')
    const log = join(dir, '.werk', 'log.jsonl')
    Bun.spawnSync(['git', 'init', '-q'], { cwd: dir })
    const add = (id: string, convo: string) =>
      Bun.spawnSync(['bun', join(import.meta.dir, 'cli.ts'), 'add', id, '--title', id], {
        cwd: dir,
        env: { ...process.env, WERK_LOG: log, WERK_SESSION: '', WERK_CONVO: convo },
      }).exitCode
    expect(add('x', 'tab-a')).toBe(0)
    expect(add('y', 'tab-a')).toBe(0)
    expect(add('z', '')).toBe(0)
    const served = await serveScratch(testPort(5), { dir })
    try {
      const accept = (id: string) =>
        fetch(served.url + '/api/change/accept', {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...served.auth },
          body: JSON.stringify({ id }),
        }).then((r) => r.json())
      const first = await accept('x')
      expect(first).toMatchObject({
        ok: true,
        accepted: ['x'],
        told: [{ id: 'x', convo: 'tab-a' }],
        pending: [{ id: 'y', convo: 'tab-a' }],
      })
      const last = await accept('z')
      expect(last).toMatchObject({ ok: true, accepted: ['z'], told: [], pending: [{ id: 'y', convo: 'tab-a' }] })
      const events = readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l))
      for (const e of events.filter((e) => e.type === 'change.accepted')) expect(e.convo).toBeUndefined()
    } finally {
      await served.stop()
    }
  })

  test('1e. a ✓ that leaves a decided card missing a fact is flagged as a refusal, and any other error is not (#ui-accept-refusal)', async () => {
    const dir = scratchDir('werk-refusal-')
    mkdirSync(join(dir, '.werk'), { recursive: true })
    const events: [string, object][] = [
      ['node.added', { id: 'root', kind: 'card', title: 'Root', status: 'decided', who: 'you' }],
      ['node.added', { id: 'g', kind: 'card', title: 'G', status: 'decided', who: 'me', body: 'Old text.' }],
      ['edge.added', { from: 'g', to: 'root', type: 'refines' }],
      ['edge.added', { from: 'g', to: 'root', type: 'depends_on', why: 'a basis' }],
      ['change.proposed', { id: 'g', ops: [{ tag: 'elaborated', old: 'Old text.', new: 'New text.' }] }],
    ]
    writeFileSync(
      join(dir, '.werk', 'log.jsonl'),
      events
        .map(([type, payload], i) => JSON.stringify({ seq: i + 1, at: new Date().toISOString(), actor: 'agent', type, payload }))
        .join('\n') + '\n',
    )
    const refusing = await serveScratch(testPort(6), { dir })
    try {
      const accept = (id: string) =>
        fetch(refusing.url + '/api/change/accept', {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...refusing.auth },
          body: JSON.stringify({ id }),
        })
      const refused = await accept('g')
      expect(refused.status).toBe(400)
      expect(await refused.json()).toMatchObject({ ok: false, refusal: true, error: expect.stringContaining('missing a fact') })
      const unknown = await accept('nowhere')
      expect(unknown.status).toBe(400)
      expect(await unknown.json()).toEqual({ ok: false, error: 'no node with the id "nowhere"' })
    } finally {
      await refusing.stop()
    }
  })

  test('1g. the ✕ on a proposed card discards it with its proposed children and options, and keeps every real card (#ui-remove-btn)', async () => {
    const dir = scratchDir('werk-discard-')
    mkdirSync(join(dir, '.werk'), { recursive: true })
    const events: [string, object][] = [
      ['node.added', { id: 'root', kind: 'card', title: 'Root', status: 'decided', who: 'you' }],
      ['node.proposed', { id: 'g', kind: 'card', title: 'G' }],
      ['edge.added', { from: 'g', to: 'root', type: 'refines' }],
      ['node.proposed', { id: 'kid', kind: 'card', title: 'Kid' }],
      ['edge.added', { from: 'kid', to: 'g', type: 'refines' }],
      ['node.proposed', { id: 'g:opt0', kind: 'option', title: 'Another way' }],
      ['edge.added', { from: 'g:opt0', to: 'g', type: 'alternative_to' }],
    ]
    const log = join(dir, '.werk', 'log.jsonl')
    writeFileSync(
      log,
      events
        .map(([type, payload], i) => JSON.stringify({ seq: i + 1, at: new Date().toISOString(), actor: 'agent', type, payload }))
        .join('\n') + '\n',
    )
    const served = await serveScratch(testPort(5), { dir })
    try {
      const res = await fetch(served.url + '/api/node/remove', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...served.auth },
        body: JSON.stringify({ id: 'g' }),
      })
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ ok: true, discarded: true })
      const discarded = readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l))
        .slice(events.length)
      expect(discarded.map((e) => [e.type, e.actor, e.payload.id])).toEqual([
        ['change.discarded', 'you', 'g:opt0'],
        ['change.discarded', 'you', 'kid'],
        ['change.discarded', 'you', 'g'],
      ])
      const graph = (await (await fetch(served.url + '/api/graph')).json()) as { nodes: { id: string }[] }
      expect(graph.nodes.map((n) => n.id)).toEqual(['root'])
    } finally {
      await served.stop()
    }
  })

  test('2. upload takes png/jpeg/gif/webp only, and nothing over 20 MB', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    const ok = await post('/api/upload', png, 'image/png')
    expect(ok.status).toBe(200)
    expect((await ok.json()).name).toEndWith('.png')

    const svg = await post('/api/upload', '<svg/>', 'image/svg+xml')
    expect(svg.status).toBe(400)
    expect((await svg.json()).error).toContain('not "image/svg+xml"')

    const before = readdirSync(join(s.werk, 'attachments')).length
    // Over the cap the server destroys the request. A client sees a 400 or a dropped
    // connection, depending on timing — either way nothing is written.
    const huge = await post('/api/upload', new Uint8Array(21 * 1024 * 1024), 'image/png').then(
      (r) => r.status,
      () => 'dropped',
    )
    expect([400, 'dropped']).toContain(huge)
    expect(readdirSync(join(s.werk, 'attachments')).length).toBe(before)
  })

  test('3. /api/image serves only a file directly under attachments', async () => {
    writeFileSync(join(s.werk, 'attachments', 'pic.png'), 'PNGDATA')
    writeFileSync(join(s.werk, 'secret.png'), 'SECRET')
    const image = `${s.url}/p/${encodeURIComponent(basename(s.dir))}/api/image`
    expect(await (await fetch(`${image}?name=pic.png`)).text()).toBe('PNGDATA')
    for (const name of ['../secret.png', '..%2Fsecret.png', '/etc/hosts', `${s.werk}/secret.png`, '']) {
      const r = await fetch(`${image}?name=${name}`)
      expect(r.status).toBe(404)
      expect(await r.text()).not.toContain('SECRET')
    }
    // #proj-address: an <img> with no project in its address would read the last project's files.
    expect((await fetch(`${s.url}/api/image?name=pic.png`)).status).toBe(404)
  })

  test('4. static files stay under web/, whatever the path', async () => {
    // #ui-routes: an address with no project opens the last project used.
    const home = await raw('/')
    expect(home.status).toBe(302)
    expect(home.location).toBe(`/p/${encodeURIComponent(basename(s.dir))}/map`)
    expect((await raw(home.location!)).body).toContain('<html')
    for (const path of [
      '/../package.json',
      '/../../etc/hosts',
      '/%2e%2e/package.json',
      '/..%2fpackage.json',
      '/../src/cli.ts',
      '//etc/hosts',
    ]) {
      const r = await raw(path)
      expect(r.status).toBe(404)
      expect(r.body).not.toContain('"devDependencies"')
    }
  })

  test('5. every pushed event carries the convo it belongs to', async () => {
    const live = await listen()
    expect((await post('/api/chat', { text: 'to main' })).status).toBe(200)
    await waitFor(() => live.events.some((e) => e.event === 'chat' && e.data.done), 'the main turn to finish')
    const fork = await (await post('/api/convo/fork', { from: 'main', atCard: 'card-x' })).json()
    expect(fork).toEqual({ ok: true, name: 'card-x' })
    expect((await post('/api/chat', { text: 'to the fork', convo: 'card-x' })).status).toBe(200)
    await waitFor(() => live.events.filter((e) => e.event === 'chat' && e.data.done).length === 2, 'the fork turn to finish')
    live.close()

    const tagged = live.events.filter((e) => ['chat', 'delta', 'status', 'context', 'background'].includes(e.event))
    expect(tagged.length).toBeGreaterThan(0)
    for (const e of tagged) expect(['main', 'card-x']).toContain(e.data.convo)
    const reply = (text: string) => live.events.find((e) => e.event === 'chat' && e.data.text === text)?.data.convo
    expect(reply('echo to main')).toBe('main')
    expect(reply('echo to the fork')).toBe('card-x')
    expect(live.events.find((e) => e.event === 'chat' && e.data.text === 'to the fork')!.data.convo).toBe('card-x')
  })

  test('6. /api/chat refuses a message with neither text nor images', async () => {
    const before = launches(s.log).length
    for (const body of [{}, { text: '   ' }, { text: '', images: [] }]) {
      const r = await post('/api/chat', body)
      expect(r.status).toBe(400)
      expect((await r.json()).error).toBe('a message needs text or an image')
    }
    expect(launches(s.log).length).toBe(before)
  })

  test('7. /api/model refuses a model or advisor outside the allow-list', async () => {
    const before = launches(s.log).length
    const bad = await post('/api/model', { model: 'claude-evil --dangerously-skip-permissions' })
    expect(bad.status).toBe(400)
    const badAdvisor = await post('/api/model', { model: 'claude-opus-5-6', advisor: 'x' })
    expect(badAdvisor.status).toBe(400)
    const oldModel = await post('/api/model', { model: 'claude-opus-5-5[1m]', advisor: null })
    expect(oldModel.status).toBe(400)
    const bareSonnet = await post('/api/model', { model: 'claude-sonnet-5-6[1m]', advisor: null })
    expect(bareSonnet.status).toBe(400)
    const badEffort = await post('/api/model', { model: 'claude-opus-5-6[1m]', advisor: null, effort: 'turbo' })
    expect(badEffort.status).toBe(400)
    await Bun.sleep(300)
    const after = launches(s.log).slice(before)
    expect(after.flat().join(' ')).not.toContain('claude-evil')
    expect(after.flat()).not.toContain('x')
    const good = await post('/api/model', { model: 'claude-opus-5-6[1m]', advisor: null, convo: 'card-x' })
    expect(good.status).toBe(200)
  })

  test('8. the diagram ?style= is stripped to [a-zA-Z0-9-] before it names a file', async () => {
    mkdirSync(s.werk, { recursive: true })
    writeFileSync(join(s.werk, 'secret.svg'), 'LEAK')
    writeFileSync(join(s.werk, 'diagram-ok-1.svg'), '<svg>ok</svg>')
    writeFileSync(join(s.werk, 'diagram-ok-1.wgrid'), 'grid source')
    expect(await (await fetch(`${s.url}/api/diagram-svg?style=ok-1`)).text()).toBe('<svg>ok</svg>')
    expect(await (await fetch(`${s.url}/api/diagram-svg?style=../ok-1`)).text()).toBe('<svg>ok</svg>')
    expect(await (await fetch(`${s.url}/api/diagram-source?style=ok/-1`)).text()).toBe('grid source')
    for (const style of ['../secret', '..%2Fsecret', '/../../secret']) {
      expect(await (await fetch(`${s.url}/api/diagram-svg?style=${style}`)).text()).not.toContain('LEAK')
      expect(await (await fetch(`${s.url}/api/diagram-source?style=${style}`)).text()).not.toContain('LEAK')
    }
    expect(existsSync(join(s.werk, 'secret.svg'))).toBe(true)
  })
})

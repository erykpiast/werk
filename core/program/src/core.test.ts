import { afterEach, expect, test } from 'bun:test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { call, streamEvents, WireError } from './wire-client.ts'
import { TOKEN_HEADER } from '@werk/wire'
import { type Core, CoreLockedError, startCore } from './core.ts'
import { readLock } from './lock.ts'
import { createMap, mapPaths } from './mapfolder.ts'
import { handlers } from './ops.ts'
import { testPorts, tmpProject } from './testkit.ts'

const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function open(name = 'shop', options: { idleExitMs?: number } = {}) {
  const project = tmpProject(name)
  cleanups.push(project.dispose)
  await createMap(project.dir)
  const core = await startCore({ root: project.dir, ports: testPorts(), ...options })
  cleanups.push(() => core.stop())
  return { ...project, core }
}

const fetchRaw = (core: Core, path: string, init: RequestInit = {}) => fetch(`${core.url}${path}`, init)

test('the core answers typed calls with the folded map', async () => {
  const { core, dir } = await open('shop')
  expect((await call(core.url, 'core.info', {})).folder).toBe('shop')
  expect((await call(core.url, 'core.info', {})).root).toBe(dir)
  const { card } = await call(core.url, 'map.show', { id: 'what' })
  expect(card).toMatchObject({ id: 'what', title: 'What shop does', status: 'decided' })
  expect((await call(core.url, 'map.show', { id: '#how' })).card.title).toBe('How shop is built')
})

test('a call for a card the map lacks is refused with a not-found code', async () => {
  const { core } = await open()
  const error = await call(core.url, 'map.show', { id: 'nope' }).catch((e) => e)
  expect(error).toBeInstanceOf(WireError)
  expect(error.code).toBe('not-found')
  expect(error.message).toContain('#nope')
})

test('a call with a bad body, an unknown operation or a wrong method is refused and the core keeps serving', async () => {
  const { core } = await open()
  const bad = await fetchRaw(core, '/api/map.show', { method: 'POST', body: 'not json' })
  expect(bad.status).toBe(400)
  expect(((await bad.json()) as { code: string }).code).toBe('bad-request')
  const noId = await fetchRaw(core, '/api/map.show', { method: 'POST', body: '{"id":""}' })
  expect(noId.status).toBe(400)
  const unknown = await fetchRaw(core, '/api/nothing.here', { method: 'POST', body: '{}', headers: { [TOKEN_HEADER]: core.token } })
  expect(unknown.status).toBe(404)
  expect(((await unknown.json()) as { code: string }).code).toBe('no-operation')
  expect((await fetchRaw(core, '/api/core.info')).status).toBe(404)
  expect((await fetchRaw(core, '/elsewhere')).status).toBe(404)
  expect((await call(core.url, 'core.info', {})).folder).toBeTruthy()
})

test('a request whose Host is not a name of this machine is refused, a read included', async () => {
  const { core } = await open()
  const refused = await fetchRaw(core, '/', { headers: { host: 'evil.example' } })
  expect(refused.status).toBe(403)
  expect((await fetchRaw(core, '/')).status).toBe(200)
})

test('a call that changes state is refused without the token and runs with it', async () => {
  const { core } = await open()
  let changed = 0
  const table = handlers as unknown as Record<string, () => Promise<unknown>>
  table['test.change'] = async () => ++changed
  cleanups.push(() => void delete table['test.change'])

  const post = (headers: Record<string, string> = {}) => fetchRaw(core, '/api/test.change', { method: 'POST', body: '{}', headers })
  expect((await post()).status).toBe(403)
  expect((await post({ [TOKEN_HEADER]: 'wrong' })).status).toBe(403)
  expect((await post({ [TOKEN_HEADER]: `${core.token}x` })).status).toBe(403)
  expect(changed).toBe(0)
  const done = await post({ [TOKEN_HEADER]: core.token })
  expect(done.status).toBe(200)
  expect(changed).toBe(1)
  // The call helper reads the token from the page, like the page does.
  expect((await call(core.url, 'test.change' as 'core.info', {})) as unknown).toBe(2)
  // Other methods that are not reads need it too, and a read needs none.
  expect((await fetchRaw(core, '/', { method: 'PUT' })).status).toBe(403)
  expect((await fetchRaw(core, '/api/map.show', { method: 'POST', body: '{"id":"what"}' })).status).toBe(200)
})

test('the page holds the token in a meta tag, and the token differs between servers', async () => {
  const { core } = await open()
  const page = await (await fetchRaw(core, '/')).text()
  expect(page).toMatch(new RegExp(`<meta name="werk-token" content="${core.token}"\\s*/?>`))
  const other = tmpProject('other')
  cleanups.push(other.dispose)
  await createMap(other.dir)
  const second = await startCore({ root: other.dir, ports: testPorts() })
  cleanups.push(() => second.stop())
  expect(second.token).not.toBe(core.token)
  expect(core.token).toMatch(/^[0-9a-f]{48}$/)
})

test('the event stream sends every logged event with the position after it, and resumes from a position', async () => {
  const { core } = await open()
  const abort = new AbortController()
  const seen: { position: number; event: { id: string } }[] = []
  for await (const item of streamEvents(core.url, 0, abort.signal)) {
    seen.push(item as { position: number; event: { id: string } })
    if (seen.length === 2) break
  }
  abort.abort()
  expect(seen.map((s) => [s.position, s.event.id])).toEqual([
    [1, 'what'],
    [2, 'how'],
  ])

  const resumed = new AbortController()
  const later: number[] = []
  const reading = (async () => {
    for await (const item of streamEvents(core.url, 2, resumed.signal)) {
      later.push(item.position)
      break
    }
  })()
  await Bun.sleep(50)
  expect(later).toEqual([])
  await core.append([{ type: 'map:root-added', at: 't', actor: 'test', id: 'third', title: 'Third' }])
  await reading
  expect(later).toEqual([3])
  resumed.abort()
})

test('an append reaches an open stream at once, and the map folds it', async () => {
  const { core } = await open()
  const abort = new AbortController()
  const iterator = streamEvents(core.url, 2, abort.signal)[Symbol.asyncIterator]()
  const next = iterator.next()
  await core.append([{ type: 'map:root-added', at: 't', actor: 'test', id: 'extra', title: 'Extra' }])
  expect(((await next).value as { event: { id: string } }).event.id).toBe('extra')
  expect((await call(core.url, 'map.show', { id: 'extra' })).card.title).toBe('Extra')
  abort.abort()
})

test('a second core on the same map is refused and names the holder, and a stopped core frees the lock', async () => {
  const { core, dir } = await open()
  const waited = Date.now()
  const second = await startCore({ root: dir, ports: testPorts(), lockWaitMs: 300 }).catch((e) => e)
  expect(Date.now() - waited).toBeGreaterThanOrEqual(250)
  expect(second).toBeInstanceOf(CoreLockedError)
  expect(second.message).toContain(`${core.port}`)
  expect(second.message).toContain(`${process.pid}`)
  expect(readLock(dir)).toEqual({ pid: process.pid, port: core.port })
  await core.stop()
  expect(readLock(dir)).toBeUndefined()
  const again = await startCore({ root: dir, ports: testPorts() })
  cleanups.push(() => again.stop())
  expect(again.port).toBeGreaterThan(0)
})

test('a busy port is skipped for the next candidate', async () => {
  const { core } = await open()
  const other = tmpProject('other')
  cleanups.push(other.dispose)
  await createMap(other.dir)
  const second = await startCore({ root: other.dir, ports: [core.port, ...testPorts()] })
  cleanups.push(() => second.stop())
  expect(second.port).not.toBe(core.port)
})

test('a core with no port to listen on fails and leaves no lock behind', async () => {
  const project = tmpProject()
  cleanups.push(project.dispose)
  await createMap(project.dir)
  const blocker = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('x') })
  cleanups.push(() => blocker.stop(true))
  await expect(startCore({ root: project.dir, ports: [blocker.port as number] })).rejects.toThrow('cannot listen')
  expect(readLock(project.dir)).toBeUndefined()
})

test('a core stops by itself after the idle time with no request', async () => {
  const { core, dir } = await open('shop', { idleExitMs: 150 })
  await core.closed
  expect(readLock(dir)).toBeUndefined()
  expect(readFileSync(mapPaths(dir).log, 'utf8').split('\n').filter(Boolean)).toHaveLength(2)
})

test('a request resets the idle time', async () => {
  const { core } = await open('shop', { idleExitMs: 300 })
  for (let i = 0; i < 4; i++) {
    await Bun.sleep(120)
    await call(core.url, 'core.info', {})
  }
  const stopped = await Promise.race([core.closed.then(() => true), Bun.sleep(0).then(() => false)])
  expect(stopped).toBe(false)
})

test('writes through the core run one at a time, so two adds of one id leave one event and one refusal', async () => {
  const { core } = await open()
  const add = () => call(core.url, 'map.add', { id: 'x', title: 'X' })
  const results = await Promise.allSettled([add(), add(), add()])
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  const refused = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
  expect(refused.map((r) => (r.reason as WireError).code)).toEqual(['refused', 'refused'])
  expect((await call(core.url, 'map.show', { id: 'x' })).card.ghost).toBe(true)
})

test('the core names the actor from the request: a claim of you is the person, and anything else is an agent', async () => {
  const { core, dir } = await open()
  await call(core.url, 'map.add', { id: 'x', title: 'X', session: 's1' })
  const agent = await call(core.url, 'map.accept', { id: 'x' }).catch((e) => e)
  expect(agent.code).toBe('refused')
  await call(core.url, 'map.accept', { id: 'x', actor: 'you' })
  const lines = readFileSync(mapPaths(dir).log, 'utf8').split('\n').filter(Boolean)
  expect(JSON.parse(lines[2] as string)).toMatchObject({ type: 'map:node-added', actor: 'agent', session: 's1' })
  expect(JSON.parse(lines[3] as string).actor).toStartWith('person:')
  expect(JSON.parse(lines[3] as string).session).toBeUndefined()
})

test('the core serves the map pages from the header index, with the token in the page, and answers an address of no built view not found', async () => {
  const project = tmpProject('shop')
  cleanups.push(project.dispose)
  await createMap(project.dir)
  // A built client, as the build writes it.
  const dist = join(project.dir, 'built')
  mkdirSync(dist)
  writeFileSync(join(dist, 'index.html'), '<meta name="werk-token" content="__WERK_TOKEN__"><title>__WERK_TITLE__</title><div>__WERK_APP__</div>')
  const core = await startCore({ root: project.dir, ports: testPorts(), dist })
  cleanups.push(() => core.stop())

  const home = await fetchRaw(core, '/map')
  expect(home.status).toBe(200)
  const text = await home.text()
  expect(text).toContain(`content="${core.token}"`)
  expect(text).toContain('What shop does')
  expect(text).toContain('How shop is built')
  expect(text).toContain('<title>Map · werk</title>')
  expect((await fetchRaw(core, '/map/what')).status).toBe(200)
  expect((await fetchRaw(core, '/map/nothing')).status).toBe(404)
  expect((await fetchRaw(core, '/board')).status).toBe(200)
  expect((await fetchRaw(core, '/board/what/01')).status).toBe(404)
  expect((await fetchRaw(core, '/elsewhere')).status).toBe(404)
  expect((await fetchRaw(core, '/map/what/extra')).status).toBe(404)
  // The token is in the page at the bare address too, which is where the command line reads it.
  expect(await (await fetchRaw(core, '/')).text()).toContain(core.token)
})

test('the header index is a read that needs no token, with each real node and no body', async () => {
  const { core } = await open('shop')
  const { nodes } = await call(core.url, 'map.index', {})
  expect(nodes.map((node) => node.id)).toEqual(['what', 'how'])
  expect(nodes[0]).toMatchObject({ kind: 'card', title: 'What shop does', status: 'decided', stale: false, postponed: false, parent: null })
  const raw = await fetchRaw(core, '/api/map.index', { method: 'POST', body: '{}' })
  expect(raw.status).toBe(200)
})

test('an accept that a decided card would not survive has its own code, and any other refusal keeps the plain one', async () => {
  const { core } = await open()
  const as = { actor: 'you' }
  await call(core.url, 'map.add', { id: 'x', title: 'X', parent: 'what' })
  await call(core.url, 'map.accept', { id: 'x', ...as })
  await call(core.url, 'map.edit', { id: 'x', who: 'me' })
  await call(core.url, 'map.kill', { id: 'x', form: 'revisit' })
  await call(core.url, 'map.status', { id: 'x', status: 'decided' })
  // Once the person decides it, the card needs an option that nobody weighed.
  await call(core.url, 'map.propose', { id: 'x', who: 'you' })
  const missing = await call(core.url, 'map.accept', { id: 'x', ...as }).catch((e) => e)
  expect(missing.code).toBe('missing-fact')
  expect(missing.message).toContain('cannot be decided')
  await call(core.url, 'map.discard', { id: 'x', ...as })
  const real = await call(core.url, 'map.accept', { id: 'x', ...as }).catch((e) => e)
  expect(real.code).toBe('refused')
  expect(real.message).toContain('already real')
})

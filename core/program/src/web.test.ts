import { afterEach, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { IndexNode } from '@werk/map'
import { createWeb, type Web } from './web.ts'

const TEMPLATE =
  '<!doctype html><meta name="werk-token" content="__WERK_TOKEN__"><script id="werk-boot">/*__WERK_BOOT__*/</script><title>__WERK_TITLE__</title><script type="module" src="/assets/app.js"></script><div id="werk-root">__WERK_APP__</div>'

const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

const card = (id: string, title: string): IndexNode => ({
  id,
  kind: 'card',
  title,
  reason: '',
  status: 'decided',
  stale: false,
  postponed: false,
  parent: null,
})
const nodes = [card('what', 'What it does'), card('how', 'How it is built')]

/** A web with a folder that holds a built client, or none. */
async function open(built = true) {
  const base = mkdtempSync(join(tmpdir(), 'werk-web-'))
  cleanups.push(() => rmSync(base, { recursive: true, force: true }))
  const dist = join(base, 'dist')
  mkdirSync(join(dist, 'assets'), { recursive: true })
  if (built) {
    writeFileSync(join(dist, 'index.html'), TEMPLATE)
    writeFileSync(join(dist, 'assets', 'app.js'), 'console.log("app")')
  }
  const web = await createWeb({ dev: false, dist })
  cleanups.push(() => web.close())
  let reads = 0
  const get = (path: string, method = 'GET') =>
    web.handle(new Request(`http://127.0.0.1${path}`, { method }), 'tok123', async () => {
      reads += 1
      return nodes
    })
  return { web, get, reads: () => reads }
}

test('a page of the map holds the server token before any script, and the cards of the index', async () => {
  const { get } = await open()
  const response = await get('/map')
  expect(response?.status).toBe(200)
  expect(response?.headers.get('content-type')).toContain('text/html')
  expect(response?.headers.get('cache-control')).toBe('no-store')
  const text = (await response?.text()) ?? ''
  expect(text.indexOf('content="tok123"')).toBeGreaterThan(-1)
  expect(text.indexOf('content="tok123"')).toBeLessThan(text.indexOf('<script'))
  expect(text).toContain('What it does')
  expect(text).toContain('<title>Map · werk</title>')
  expect(text).not.toContain('__WERK_')
})

test('a card address answers for a card of the index and is not found for any other', async () => {
  const { get } = await open()
  expect((await get('/map/how'))?.status).toBe(200)
  expect((await get('/map/nothing'))?.status).toBe(404)
})

test('the bare address needs no read of the map, and a page of a view that is not built is not served', async () => {
  const { get, reads } = await open()
  expect((await get('/'))?.status).toBe(200)
  expect(reads()).toBe(0)
  expect(await get('/board')).toBeUndefined()
  expect(await get('/map/a/b')).toBeUndefined()
})

test('a client that is not built still serves the token and says what to run', async () => {
  const { get } = await open(false)
  for (const path of ['/', '/map']) {
    const response = await get(path)
    expect(response?.status, path).toBe(503)
    const text = (await response?.text()) ?? ''
    expect(text, path).toContain('content="tok123"')
    expect(text, path).toContain('make build-client')
  }
})

test('a built asset is served with a cache that never expires, and a file outside the assets is not served', async () => {
  const { get } = await open()
  const asset = await get('/assets/app.js')
  expect(asset?.status).toBe(200)
  expect(await asset?.text()).toBe('console.log("app")')
  expect(asset?.headers.get('cache-control')).toContain('immutable')
  expect((await get('/assets/missing.js'))?.status).toBe(404)
  expect((await get('/assets/%2e%2e/index.html'))?.status).not.toBe(200)
  expect(await get('/package.json')).toBeUndefined()
  expect(await get('/@fs/etc/passwd')).toBeUndefined()
})

test('the page shell is never served as an asset, and a request that is not a read of the web is left to the core', async () => {
  const { get } = await open()
  expect(await get('/index.html')).toBeUndefined()
  expect(await get('/map', 'POST')).toBeUndefined()
  expect(await get('/api/events')).toBeUndefined()
})

test('in dev mode Vite transforms the client on request, and no file outside the client and its packages is read', async () => {
  const web: Web = await createWeb({ dev: true })
  cleanups.push(() => web.close())
  const get = (path: string) => web.handle(new Request(`http://127.0.0.1${path}`), 'tok123', async () => nodes)

  const page = await get('/map')
  const text = (await page?.text()) ?? ''
  expect(text).toContain('/@vite/client')
  expect(text).toContain('src="/src/main.tsx"')
  expect(text).toContain('content="tok123"')

  const module = await get('/src/main.tsx')
  expect(module?.status).toBe(200)
  expect(module?.headers.get('content-type')).toContain('javascript')
  expect(await module?.text()).toContain('hydrateRoot')
  expect((await get('/@vite/client'))?.status).toBe(200)
  expect((await get('/src/does-not-exist.tsx'))?.status).toBe(404)
  expect(await get('/@fs/etc/passwd')).toBeUndefined()
  expect(await get('/etc/passwd')).toBeUndefined()
}, 60000)

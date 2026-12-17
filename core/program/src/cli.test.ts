import { afterEach, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createFileStore } from '@werk/store-file'
import { call } from './wire-client.ts'
import { readLock } from './lock.ts'
import { mapPaths } from './mapfolder.ts'
import { serve, tmpProject, werk } from './testkit.ts'

const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})
const project = (name?: string, options?: { git?: boolean }) => {
  const p = tmpProject(name, options)
  cleanups.push(p.dispose)
  return p
}
/** Stops a core that the command line started by itself. */
const reapAutoCore = (dir: string) =>
  cleanups.push(async () => {
    const pid = readLock(dir)?.pid
    if (pid) process.kill(pid, 'SIGTERM')
    for (let i = 0; i < 100 && readLock(dir); i++) await Bun.sleep(20)
  })

test('werk serve in an empty folder creates the map, writes the ignore file and serves', async () => {
  const { dir } = project('my-shop', { git: true })
  const server = await serve(dir)
  cleanups.push(server.stop)
  expect(server.output()).toContain('created the map')
  expect(server.output()).toContain('werk serving my-shop at http://127.0.0.1:')

  const paths = mapPaths(dir)
  expect(existsSync(paths.log)).toBe(true)
  expect(readFileSync(paths.ignore, 'utf8')).toBe('*\n!.gitignore\n!log.jsonl\n!pipeline.jsonl\n')
  const { events } = await createFileStore(paths.log).read()
  expect(events.map((e) => [e.type, e.id, e.title])).toEqual([
    ['map:root-added', 'what', 'What my-shop does'],
    ['map:root-added', 'how', 'How my-shop is built'],
  ])
  expect((await call(server.url, 'map.show', { id: 'what' })).card).toMatchObject({ status: 'decided', title: 'What my-shop does' })
  expect((await call(server.url, 'map.show', { id: 'how' })).card).toMatchObject({ status: 'decided', title: 'How my-shop is built' })
})

test('werk show what prints the requirements top card, through the core that serve started', async () => {
  const { dir } = project('my-shop')
  const server = await serve(dir)
  cleanups.push(server.stop)
  const result = await werk(dir, ['show', 'what'])
  expect(result).toEqual({ out: '#what — What my-shop does\nstatus: decided\n', err: '', code: 0 })
})

test('werk show starts a local core when none runs, and a second call finds it', async () => {
  const { dir } = project('my-shop')
  const server = await serve(dir)
  await server.stop()
  expect(readLock(dir)).toBeUndefined()
  reapAutoCore(dir)

  const first = await werk(dir, ['show', 'how'])
  expect(first.code).toBe(0)
  expect(first.out).toContain('#how — How my-shop is built')
  const started = readLock(dir)
  expect(started?.port).toBeGreaterThan(0)
  const second = await werk(join(dir), ['show', 'what'])
  expect(second.code).toBe(0)
  expect(readLock(dir)).toEqual(started)
})

test('werk show finds the map from a folder below it', async () => {
  const { dir } = project('my-shop')
  const server = await serve(dir)
  cleanups.push(server.stop)
  const sub = join(dir, 'deep', 'er')
  Bun.spawnSync(['mkdir', '-p', sub])
  expect((await werk(sub, ['show', 'what'])).out).toContain('What my-shop does')
})

test('a second serve on a served map fails and names the first server', async () => {
  const { dir } = project()
  const server = await serve(dir)
  cleanups.push(server.stop)
  const second = await werk(dir, ['serve'])
  expect(second.code).toBe(1)
  expect(second.err).toContain('already serves this map')
  expect(second.err).toContain(server.url)
})

test('every verb but serve fails in a folder with no map at or above it, and creates nothing', async () => {
  const { dir } = project()
  const result = await werk(dir, ['show', 'what'])
  expect(result.code).toBe(1)
  expect(result.err).toContain('no map at or above')
  expect(result.err).toContain('werk serve')
  expect(existsSync(join(dir, '.werk'))).toBe(false)
})

test('a card the map lacks fails the call with a message', async () => {
  const { dir } = project()
  const server = await serve(dir)
  cleanups.push(server.stop)
  const result = await werk(dir, ['show', 'nope'])
  expect(result.code).toBe(1)
  expect(result.err).toBe('werk: no card #nope in the map\n')
})

test('a call it cannot read exits with the usage code and a verb that fails exits with another', async () => {
  const { dir } = project()
  expect((await werk(dir, ['show'])).code).toBe(2)
  expect((await werk(dir, ['bogus'])).code).toBe(2)
  expect((await werk(dir, ['serve', '--port', 'abc'])).code).toBe(2)
  expect((await werk(dir, ['serve', 'extra'])).code).toBe(2)
  expect((await werk(dir, ['show', 'what'])).code).toBe(1)
})

test('werk with no verb, and werk help, list every verb with its usage', async () => {
  const { dir } = project()
  for (const args of [[], ['help']]) {
    const result = await werk(dir, args)
    expect(result.code).toBe(0)
    for (const usage of ['help', 'serve [--port <n>]', 'show <id>']) expect(result.out).toContain(usage)
  }
})

test('serve in a folder under a map serves that map and does not create a second one', async () => {
  const { dir } = project()
  const first = await serve(dir)
  await first.stop()
  const sub = join(dir, 'sub')
  Bun.spawnSync(['mkdir', sub])
  const second = await serve(sub)
  cleanups.push(second.stop)
  expect(second.output()).not.toContain('created the map')
  expect(existsSync(join(sub, '.werk'))).toBe(false)
})

test('serve takes its port from the range of this run', async () => {
  const { dir } = project()
  const server = await serve(dir)
  cleanups.push(server.stop)
  const port = Number(new URL(server.url).port)
  expect(port).toBeGreaterThanOrEqual(Number(process.env.WERK_PORT_FIRST ?? 0))
  expect(port).toBeLessThanOrEqual(Number(process.env.WERK_PORT_LAST ?? 65535))
})

test('serve stops on a terminate signal and frees the lock', async () => {
  const { dir } = project()
  const server = await serve(dir)
  await server.stop()
  expect(server.proc.exitCode).toBe(0)
  expect(readLock(dir)).toBeUndefined()
})

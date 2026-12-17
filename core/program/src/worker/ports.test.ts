import { afterEach, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createPortRegistry, DEFAULT_POOL, portSettings } from './ports.ts'

const dirs: string[] = []
const fresh = () => {
  const dir = mkdtempSync(join(tmpdir(), 'werk-ports-test-'))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})
const pool = { first: 100, last: 129, size: 10 }

test('two builds and a merge that run at once each hold a different range', () => {
  const registry = createPortRegistry(fresh(), pool)
  const a = registry.claim('build of 1')
  const b = registry.claim('build of 2')
  const m = registry.claim('merge of 3')
  expect([a.first, b.first, m.first]).toEqual([100, 110, 120])
  expect([a.last, b.last, m.last]).toEqual([109, 119, 129])
})

test('a range is free again when its tree is removed', () => {
  const registry = createPortRegistry(fresh(), pool)
  const a = registry.claim('a')
  registry.claim('b')
  a.release()
  expect(registry.claim('c').first).toBe(100)
})

test('a claim with every range held fails and names the pool', () => {
  const registry = createPortRegistry(fresh(), { first: 1, last: 10, size: 10 })
  registry.claim('a')
  expect(() => registry.claim('b')).toThrow('every range of ports is held')
})

test('two registries over one folder, as two runs on one machine, never hold one range', () => {
  const dir = fresh()
  const one = createPortRegistry(dir, pool)
  const two = createPortRegistry(dir, pool)
  expect(one.claim('x').first).toBe(100)
  expect(two.claim('y').first).toBe(110)
})

test('the range of a process that is gone is taken again, and a record of a live process is kept', () => {
  const dir = fresh()
  writeFileSync(join(dir, '100'), JSON.stringify({ pid: 2 ** 22 + 12345, tree: 'dead' }))
  writeFileSync(join(dir, '110'), JSON.stringify({ pid: process.pid, tree: 'live' }))
  const range = createPortRegistry(dir, pool).claim('new')
  expect(range.first).toBe(100)
  expect(readdirSync(dir).sort()).toEqual(['100', '110'])
})

test('a record that cannot be read counts as held, and a release removes only its own file', () => {
  const dir = fresh()
  writeFileSync(join(dir, '100'), 'not json')
  const registry = createPortRegistry(dir, pool)
  const range = registry.claim('a')
  expect(range.first).toBe(110)
  range.release()
  expect(existsSync(join(dir, '110'))).toBe(false)
  expect(existsSync(join(dir, '100'))).toBe(true)
})

test('the settings give the pool and the folder, and fall back to the defaults', () => {
  expect(portSettings({}).pool).toEqual(DEFAULT_POOL)
  const set = portSettings({ WERK_TREE_PORT_FIRST: '5', WERK_TREE_PORT_LAST: '50', WERK_TREE_PORT_SIZE: '5', WERK_TREE_PORTS_DIR: '/d' })
  expect(set).toEqual({ pool: { first: 5, last: 50, size: 5 }, dir: '/d' })
})

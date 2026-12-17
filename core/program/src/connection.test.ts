import { afterEach, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CONNECTION_STALE_MS } from '@werk/build'
import { probeOptions, readConnection, startProbe, waitUntilUp, writeConnection } from './connection.ts'
import { gateHarness } from './worker/gate.ts'
import { mapPaths } from './mapfolder.ts'

const roots: string[] = []
const project = () => {
  const root = mkdtempSync(join(tmpdir(), 'werk-conn-'))
  roots.push(root)
  mkdirSync(mapPaths(root).folder, { recursive: true })
  return root
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

test('with no status file, an unreadable one or a status a minute old, the connection reads as none', () => {
  const root = project()
  expect(readConnection(root)).toBe('none')
  writeFileSync(mapPaths(root).connection, 'garbage')
  expect(readConnection(root)).toBe('none')
  writeConnection(root, 'down', 1000)
  expect(readConnection(root, 1000 + 5000)).toBe('down')
  expect(readConnection(root, 1000 + CONNECTION_STALE_MS)).toBe('none')
})

test('a probe writes up when the provider answers and down when it does not, and stops writing when stopped', async () => {
  const root = project()
  let answer = false
  const probe = startProbe(root, {
    url: 'http://provider.test',
    intervalMs: 20,
    fetch: async () => {
      if (!answer) throw new Error('no route to host')
    },
  })
  await probe.first
  expect(readConnection(root)).toBe('down')
  answer = true
  while (readConnection(root) !== 'up') await Bun.sleep(10)
  probe.stop()
  writeConnection(root, 'down')
  await Bun.sleep(60)
  expect(readConnection(root)).toBe('down')
})

test('the probe setting names the provider, takes a whole interval, and turns off with the word off', () => {
  expect(probeOptions({})?.url).toBe('https://api.anthropic.com')
  expect(probeOptions({ WERK_PROBE_URL: 'http://x.test', WERK_PROBE_INTERVAL_MS: '250' })).toEqual({ url: 'http://x.test', intervalMs: 250 })
  expect(probeOptions({ WERK_PROBE_INTERVAL_MS: 'soon' })?.intervalMs).toBe(10_000)
  expect(probeOptions({ WERK_PROBE_URL: 'off' })).toBeUndefined()
})

test('a wait ends when the status stops saying down, or when the signal aborts, with no limit of its own', async () => {
  let state: 'down' | 'up' = 'down'
  const waited = waitUntilUp(() => state, new AbortController().signal, 5)
  await Bun.sleep(40)
  state = 'up'
  await waited
  const abort = new AbortController()
  const stuck = waitUntilUp(() => 'down', abort.signal, 5)
  abort.abort()
  await stuck
})

test('the gated harness starts no session while the status says down, and starts a fresh one when it says up', async () => {
  let state: 'down' | 'up' | 'none' = 'down'
  const starts: string[] = []
  const harness = gateHarness(
    {
      name: 'fake',
      capabilities: { resume: false, permissionAsks: false, partialMessages: false, cost: false },
      start: async (options) => {
        starts.push(options.prompt)
        return {} as never
      },
    },
    () => state,
    new AbortController().signal,
    5,
  )
  const started = harness.start({ role: 'grader', cwd: '.', prompt: 'grade' }, {} as never)
  await Bun.sleep(40)
  expect(starts).toEqual([])
  state = 'up'
  await started
  expect(starts).toEqual(['grade'])
  state = 'none'
  await harness.start({ role: 'builder', cwd: '.', prompt: 'build' }, {} as never)
  expect(starts).toEqual(['grade', 'build'])
})

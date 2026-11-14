import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileConnection, probeProvider, readConnection, watchConnection, writeConnection } from './connection.ts'

let dir: string
let path: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'werk-connection-'))
  path = join(dir, 'connection.json')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const NOW = Date.parse('2026-11-14T10:00:00.000Z')
const at = (ms: number) => new Date(NOW + ms).toISOString()
const status = (up: boolean, checkedMs: number, reason?: string) => ({
  up,
  since: at(checkedMs),
  checkedAt: at(checkedMs),
  ...(reason ? { reason } : {}),
})

describe('the status file (#build-offline)', () => {
  test('a written status reads back, and no temporary file stays', () => {
    writeConnection(status(false, 0, 'ENOTFOUND'), path)
    expect(readConnection(path)).toEqual(status(false, 0, 'ENOTFOUND'))
    expect(readdirSync(dir)).toEqual(['connection.json'])
  })

  test('a missing or damaged file reads as no status', () => {
    expect(readConnection(path)).toBeUndefined()
    Bun.write(path, '{"up":')
    expect(readConnection(path)).toBeUndefined()
  })
})

describe('the probe of the provider', () => {
  const answering = (status: number) => (async () => new Response(null, { status })) as unknown as typeof fetch

  test('any answer below 500 means the connection works, a 404 from the API root included', async () => {
    expect(await probeProvider('http://provider.test', answering(404))).toEqual({ up: true })
    expect(await probeProvider('http://provider.test', answering(200))).toEqual({ up: true })
  })

  test('a server error means the provider cannot take requests', async () => {
    expect(await probeProvider('http://provider.test', answering(529))).toEqual({ up: false, reason: 'the provider answered 529' })
  })

  test('a network error is down, with its text as the reason', async () => {
    const refused = (async () => {
      throw new Error('connect ECONNREFUSED')
    }) as unknown as typeof fetch
    expect(await probeProvider('http://provider.test', refused)).toEqual({ up: false, reason: 'connect ECONNREFUSED' })
  })

  test('an answer that never comes is down once the timeout passes', async () => {
    const hang = ((_: unknown, init?: RequestInit) =>
      new Promise((_, reject) =>
        init?.signal?.addEventListener('abort', () => reject(new Error('the operation timed out'))),
      )) as unknown as typeof fetch
    expect(await probeProvider('http://provider.test', hang, 20)).toMatchObject({ up: false, reason: 'the operation timed out' })
  })
})

describe('the server writes the status', () => {
  test('each probe is written, and since moves only when the answer flips', async () => {
    const answers = [{ up: false, reason: 'ENOTFOUND' }, { up: false, reason: 'ENOTFOUND' }, { up: true }]
    let n = 0
    const w = watchConnection({ path, everyMs: 3_600_000, probe: async () => answers[n++], now: () => new Date(NOW + n * 1000) })
    await w.sample() // the immediate probe, started by watchConnection, may still be running; this one is skipped then
    await Bun.sleep(5)
    const first = readConnection(path)!
    expect(first.up).toBe(false)
    await w.sample()
    const second = readConnection(path)!
    await w.sample()
    const third = readConnection(path)!
    w.stop()
    expect(second.since).toBe(first.since)
    expect(third).toMatchObject({ up: true })
    expect(third.since).not.toBe(first.since)
    expect(third.reason).toBeUndefined()
  })
})

describe('a build process reads the status', () => {
  /** A clock the sleep moves, so no test waits in real time. */
  function clock(start = NOW) {
    let t = start
    return {
      now: () => t,
      sleep: async (ms: number) => {
        t += ms
      },
    }
  }

  test('no model step waits when there is no status or the connection is up', async () => {
    const c = clock()
    const port = fileConnection({ path, ...c })
    expect(await port.wait()).toBe(true)
    writeConnection(status(true, 0), path)
    expect(await port.wait()).toBe(true)
    expect(c.now()).toBe(NOW)
  })

  test('a model step waits while the status says down, with no time limit, and starts when it says up', async () => {
    writeConnection(status(false, 0, 'ENOTFOUND'), path)
    const c = clock()
    // The server probes while the build waits, and the outage lasts ten hours: an overnight outage.
    const sleep = async (ms: number) => {
      await c.sleep(ms)
      writeConnection(status(c.now() - NOW >= 10 * 3600_000, c.now() - NOW, 'ENOTFOUND'), path)
    }
    const port = fileConnection({ path, now: c.now, sleep, pollMs: 5_000 })
    expect(await port.wait()).toBe(true)
    expect(c.now() - NOW).toBeGreaterThanOrEqual(10 * 3600_000)
  })

  test('the wait ends false when the build is stopped', async () => {
    writeConnection(status(false, 0), path)
    const ctl = new AbortController()
    const c = clock()
    const port = fileConnection({ path, now: c.now, sleep: async (ms) => (ctl.abort(), c.sleep(ms)), pollMs: 1_000 })
    expect(await port.wait(ctl.signal)).toBe(false)
  })

  test('a down status that no probe refreshes has no writer, so it does not hold a build', async () => {
    writeConnection(status(false, -10 * 60_000), path)
    const c = clock()
    const port = fileConnection({ path, ...c, staleMs: 60_000 })
    expect(await port.wait()).toBe(true)
    expect(c.now()).toBe(NOW)
  })

  test('with no status, or a status no probe refreshes, a session is not offline and nothing waits', async () => {
    const c = clock()
    const port = fileConnection({ path, ...c, staleMs: 60_000 })
    expect(await port.confirm(NOW)).toBeUndefined()
    writeConnection(status(false, -10 * 60_000, 'ENOTFOUND'), path)
    expect(await port.confirm(NOW)).toBeUndefined()
    expect(c.now()).toBe(NOW)
  })

  test('a session that ended while the status says down is offline, with the status reason', async () => {
    writeConnection(status(false, 0, 'ENOTFOUND'), path)
    const port = fileConnection({ path, ...clock() })
    expect(await port.confirm(NOW + 1)).toBe('ENOTFOUND')
  })

  test('a session that ended before a probe that says up is not offline', async () => {
    writeConnection(status(true, 100), path)
    const port = fileConnection({ path, ...clock() })
    expect(await port.confirm(NOW + 50)).toBeUndefined()
  })

  test('a session that ended after the last probe waits for the next one and takes its answer', async () => {
    writeConnection(status(true, 0), path)
    const c = clock()
    const sleep = async (ms: number) => {
      await c.sleep(ms)
      if (c.now() - NOW >= 3_000) writeConnection(status(false, c.now() - NOW, 'ECONNRESET'), path)
    }
    const port = fileConnection({ path, now: c.now, sleep })
    expect(await port.confirm(NOW + 1_000)).toBe('ECONNRESET')
  })

  test('with no probe after the session, the wait ends and the session is not offline', async () => {
    writeConnection(status(true, 0), path)
    const c = clock()
    const port = fileConnection({ path, ...c, confirmMs: 2_000 })
    expect(await port.confirm(NOW + 1_000)).toBeUndefined()
    expect(c.now() - NOW).toBeGreaterThanOrEqual(2_000)
    expect(existsSync(path)).toBe(true)
  })
})

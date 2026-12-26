// #proj-serve-trust through a real `werk serve`: where it listens, what it refuses, and that a
// refused request reaches no agent.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { connect } from 'node:net'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { TOKEN_HEADER } from './serve-guard.ts'
import { serveScratch, stdinOf, waitFor, type Served } from './test/harness.ts'
import { testPort } from './test/test-ports.ts'

const PORT = testPort(7)
let s: Served

beforeAll(async () => {
  s = await serveScratch(PORT)
})

afterAll(async () => {
  await s?.stop()
})

const chat = (text: string, headers: Record<string, string>) =>
  fetch(`${s.url}/api/chat`, { method: 'POST', headers, body: JSON.stringify({ text }) })

/** This machine's own addresses on a network: the ones another machine would call. */
const outside = Object.values(networkInterfaces())
  .flat()
  .filter((a) => a && !a.internal && a.family === 'IPv4')
  .map((a) => a!.address)

const reaches = (host: string) =>
  new Promise<boolean>((resolve) => {
    const socket = connect({ host, port: PORT })
    const done = (ok: boolean) => {
      socket.destroy()
      resolve(ok)
    }
    socket.setTimeout(1000, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })

describe('serve access', () => {
  test.skipIf(!outside.length)('the server does not listen on a network address', async () => {
    expect(await reaches('127.0.0.1')).toBe(true)
    for (const address of outside) expect(await reaches(address)).toBe(false)
  })

  test('a change with no token, a wrong one or a foreign origin is refused and reaches no agent', async () => {
    const none = await chat('refused-1', {})
    expect(none.status).toBe(403)
    expect(none.headers.get('x-werk-refused')).toBe('token')
    expect((await chat('refused-2', { [TOKEN_HEADER]: 'wrong' })).status).toBe(403)
    expect((await chat('refused-3', { ...s.auth, origin: 'http://evil.example' })).status).toBe(403)
    expect((await chat('refused-4', { ...s.auth, host: 'evil.example' })).status).toBe(403)
    expect((await chat('taken', s.auth)).status).toBe(200)
    await waitFor(() => JSON.stringify(stdinOf(s.log)).includes('taken'), 'the agent to get the message')
    expect(JSON.stringify(stdinOf(s.log))).not.toContain('refused-')
  })

  test('a foreign host name reads nothing, the page with the token included', async () => {
    for (const path of ['/', '/api/projects', '/api/chat/history', '/app.js']) {
      const r = await fetch(s.url + path, { headers: { host: 'evil.example' }, redirect: 'manual' })
      expect(r.status).toBe(403)
      expect(await r.text()).not.toContain(s.auth[TOKEN_HEADER])
    }
  })

  test('the lock holds the token for this user alone, and no log or transcript holds it', async () => {
    const lock = join(s.werk, 'serve.lock')
    expect(JSON.parse(readFileSync(lock, 'utf8')).token).toBe(s.auth[TOKEN_HEADER])
    expect(statSync(lock).mode & 0o777).toBe(0o600)
    const files = readdirSync(s.werk, { recursive: true, encoding: 'utf8' })
      .filter((f) => f !== 'serve.lock')
      .map((f) => join(s.werk, f))
      .filter((f) => existsSync(f) && statSync(f).isFile())
    for (const f of [...files, s.log]) expect(readFileSync(f, 'utf8')).not.toContain(s.auth[TOKEN_HEADER])
    expect(s.out()).not.toContain(s.auth[TOKEN_HEADER])
  })
})

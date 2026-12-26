// #proj-serve-trust: who may call the server.
import { describe, expect, test } from 'bun:test'
import {
  type Caller,
  LISTEN_HOST,
  newToken,
  PAGE_POLICY,
  pageWithToken,
  projectFileHeaders,
  refusal,
  TOKEN_HEADER,
  tokenInPage,
} from './serve-guard.ts'

const TOKEN = 'secret-token'
const get = (host: string, over: Partial<Caller> = {}): Caller => ({ method: 'GET', peer: '127.0.0.1', headers: { host }, ...over })
const post = (headers: Record<string, string> = {}): Caller => ({
  method: 'POST',
  peer: '127.0.0.1',
  headers: { host: 'localhost:4000', [TOKEN_HEADER]: TOKEN, ...headers },
})

describe('serve-guard', () => {
  test('the server listens on the loopback address', () => {
    expect(LISTEN_HOST).toBe('127.0.0.1')
  })

  test('a loopback host name reads with no token', () => {
    for (const host of ['localhost:4000', 'LOCALHOST:4000', '127.0.0.1:4000', '[::1]:4000', 'localhost'])
      expect(refusal(get(host), TOKEN)).toBeNull()
    expect(refusal(get('localhost', { method: 'HEAD' }), TOKEN)).toBeNull()
  })

  test('every other host name is refused, for a read too', () => {
    for (const host of [
      '',
      'evil.example',
      'evil.example:4000',
      '192.168.0.2:4000',
      '0.0.0.0:4000',
      'localhost.evil.example',
      '127.0.0.1.evil.example',
      'evil@localhost',
      'localhost:4000/x',
    ])
      expect(refusal(get(host), TOKEN)?.error).toContain('loopback host name')
    expect(refusal({ method: 'GET', peer: '127.0.0.1', headers: {} }, TOKEN)).not.toBeNull()
  })

  test('a connection from another address is refused, whatever it claims to be', () => {
    for (const peer of ['192.168.0.2', '::ffff:192.168.0.2', 'fe80::1', '10.127.0.1', undefined])
      expect(refusal(get('localhost', { peer }), TOKEN)?.error).toBe('werk answers only this computer')
    for (const peer of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) expect(refusal(get('localhost', { peer }), TOKEN)).toBeNull()
  })

  test('a change needs the exact token', () => {
    expect(refusal(post(), TOKEN)).toBeNull()
    for (const sent of ['', 'secret-tokeN', 'secret-token-longer']) expect(refusal(post({ [TOKEN_HEADER]: sent }), TOKEN)?.token).toBe(true)
    expect(refusal({ method: 'POST', peer: '::1', headers: { host: 'localhost' } }, TOKEN)?.token).toBe(true)
    for (const method of ['PUT', 'DELETE', 'PATCH', 'OPTIONS'])
      expect(refusal({ method, peer: '::1', headers: { host: 'localhost' } }, TOKEN)?.token).toBe(true)
  })

  test('a change from another origin is refused, with the token or without one', () => {
    expect(refusal(post({ origin: 'http://localhost:4000' }), TOKEN)).toBeNull()
    for (const origin of ['http://evil.example', 'http://localhost:3000', 'https://localhost:4000', 'null']) {
      expect(refusal(post({ origin }), TOKEN)?.error).toContain('another origin')
      expect(refusal(post({ origin }), undefined)?.error).toContain('another origin')
    }
  })

  test('a server with no token yet takes its own page and the command line, and no one else', () => {
    expect(
      refusal({ method: 'POST', peer: '127.0.0.1', headers: { host: 'localhost:4000', origin: 'http://localhost:4000' } }, undefined),
    ).toBeNull()
    expect(refusal({ method: 'POST', peer: '127.0.0.1', headers: { host: 'localhost:4000' } }, undefined)).toBeNull()
    expect(refusal({ method: 'POST', peer: '192.168.0.2', headers: { host: 'localhost:4000' } }, undefined)).not.toBeNull()
  })

  test('each token is new, and travels in the page', () => {
    const token = newToken()
    expect(token).not.toBe(newToken())
    expect(token.length).toBeGreaterThanOrEqual(43)
    const page = pageWithToken('<head>\n</head><body></body>', token)
    expect(tokenInPage(page)).toBe(token)
    expect(pageWithToken('<head></head>', undefined)).toBe('<head></head>')
    expect(tokenInPage('<head></head>')).toBeUndefined()
  })

  test('a file of the project gets an origin of its own, where its scripts still run', () => {
    const headers = projectFileHeaders('text/html; charset=utf-8')
    expect(headers['content-type']).toBe('text/html; charset=utf-8')
    expect(headers['x-content-type-options']).toBe('nosniff')
    const [directive, ...allowed] = headers['content-security-policy'].split(' ')
    expect(directive).toBe('sandbox')
    expect(allowed).toContain('allow-scripts')
    // Each of these gives the file werk's origin back.
    expect(allowed).not.toContain('allow-same-origin')
    expect(allowed).not.toContain('allow-popups-to-escape-sandbox')
  })

  test("a file of the project is never a script of werk's page", () => {
    for (const type of ['text/javascript; charset=utf-8', 'application/javascript', 'application/ecmascript'])
      expect(projectFileHeaders(type)['content-type']).toBe('text/plain; charset=utf-8')
    expect(projectFileHeaders('image/svg+xml; charset=utf-8')['content-type']).toBe('image/svg+xml; charset=utf-8')
  })

  test("werk's page runs scripts from its own files only, with nothing inline", () => {
    expect(PAGE_POLICY).toContain("script-src 'self';")
    expect(PAGE_POLICY).not.toContain('unsafe')
  })
})

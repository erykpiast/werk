import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PORTS_LINE } from './build-prompt.ts'
import { FIRST_PORT, PORT_FIRST_ENV, PORT_LAST_ENV, PORT_LEASES_ENV, portsFor, RANGE_SIZE, RANGES } from './ports.ts'
import { runCheck } from './loop.ts'
import { runHeadless } from './prototype.ts'
import { fakeClaude } from './testing/fixture.ts'

const fresh = () => mkdtempSync(join(tmpdir(), 'werk-ports-test-'))
const first = (env: Record<string, string>) => Number(env[PORT_FIRST_ENV])

describe('the port range of a tree (#build-tree-ports)', () => {
  test('two live trees get two ranges that do not overlap', () => {
    const dir = fresh()
    const a = portsFor(fresh(), dir)
    const b = portsFor(fresh(), dir)
    expect(a).toEqual({ [PORT_FIRST_ENV]: String(FIRST_PORT), [PORT_LAST_ENV]: String(FIRST_PORT + RANGE_SIZE - 1) })
    expect(first(b)).toBe(FIRST_PORT + RANGE_SIZE)
  })

  test('the same tree keeps its range', () => {
    const dir = fresh()
    const tree = fresh()
    portsFor(fresh(), dir)
    expect(portsFor(tree, dir)).toEqual(portsFor(tree, dir))
  })

  test('the range of a removed tree is free again', () => {
    const dir = fresh()
    const gone = fresh()
    const a = portsFor(gone, dir)
    rmSync(gone, { recursive: true })
    expect(portsFor(fresh(), dir)).toEqual(a)
  })

  test('the range that a dead process held is free again', () => {
    const dir = fresh()
    const dead = spawnSync('true').pid
    mkdirSync(join(dir, '0'))
    writeFileSync(join(dir, '0', 'lease.json'), JSON.stringify({ tree: fresh(), pid: dead }))
    expect(first(portsFor(fresh(), dir))).toBe(FIRST_PORT)
  })

  test('with every range held, it says so', () => {
    const dir = fresh()
    for (let n = 0; n < RANGES; n++) portsFor(fresh(), dir)
    expect(() => portsFor(fresh(), dir)).toThrow(`every one of the ${RANGES} port ranges is held by a live tree`)
  })

  test('the ranges end below the ports the system hands out for port 0', () => {
    expect(FIRST_PORT + RANGES * RANGE_SIZE).toBeLessThanOrEqual(49_152)
  })

  test('a check gets its tree\'s range in its environment', async () => {
    const tree = fresh()
    const r = await runCheck(tree, `echo "$${PORT_FIRST_ENV}-$${PORT_LAST_ENV}"`)
    const env = portsFor(tree)
    expect(r.output?.trim()).toBe(`${env[PORT_FIRST_ENV]}-${env[PORT_LAST_ENV]}`)
  })
})

describe('the port range of an agent session (#build-tree-ports)', () => {
  const PATH = process.env.PATH
  afterEach(() => {
    delete process.env[PORT_LEASES_ENV]
  })
  afterAll(() => {
    process.env.PATH = PATH
    delete process.env.FAKE_CLAUDE_SCRIPT
  })
  /** The fake agent writes its own environment into the tree, as its tool call would see it. */
  const scriptFake = () => {
    const fake = fakeClaude([{ sh: [`echo "$${PORT_FIRST_ENV} $${PORT_LAST_ENV} $TMPDIR" > session-env`], result: 'done' }])
    process.env.PATH = `${fake.bin}:${PATH}`
    process.env.FAKE_CLAUDE_SCRIPT = fake.script
    return fake
  }
  const seen = (tree: string) => readFileSync(join(tree, 'session-env'), 'utf8').trim().split(' ')

  test('a session that shares its tree, a judge, gets the same range as the builder and its checks', async () => {
    const dir = fresh()
    process.env[PORT_LEASES_ENV] = dir
    scriptFake()
    const tree = fresh()
    await runHeadless(tree, 'x', { role: 'builder', timeoutMs: 10_000, logPath: join(tree, 'b.jsonl'), ownTree: true })
    const builder = seen(tree)
    rmSync(join(tree, 'session-env'))
    await runHeadless(tree, 'x', { role: 'grader', timeoutMs: 10_000, logPath: join(tree, 'g.jsonl') })
    const env = portsFor(tree, dir)
    expect(builder.slice(0, 2)).toEqual([env[PORT_FIRST_ENV], env[PORT_LAST_ENV]])
    expect(seen(tree).slice(0, 2)).toEqual(builder.slice(0, 2))
    expect(seen(tree)[2]).toContain('werk-agent-tmp-')
  })

  test('two trees at the same time get ranges that do not overlap', async () => {
    process.env[PORT_LEASES_ENV] = fresh()
    scriptFake()
    const a = fresh()
    const b = fresh()
    await runHeadless(a, 'x', { role: 'reviewer', timeoutMs: 10_000, logPath: join(a, 'e.jsonl') })
    await runHeadless(b, 'x', { role: 'reviewer', timeoutMs: 10_000, logPath: join(b, 'e.jsonl') })
    expect(Number(seen(b)[0])).toBe(Number(seen(a)[0]) + RANGE_SIZE)
  })

  test('with every range held, the session does not start and says why', async () => {
    const dir = fresh()
    process.env[PORT_LEASES_ENV] = dir
    for (let n = 0; n < RANGES; n++) portsFor(fresh(), dir)
    const fake = scriptFake()
    const tree = fresh()
    const r = await runHeadless(tree, 'x', { role: 'grader', timeoutMs: 10_000, logPath: join(tree, 'e.jsonl') })
    expect(r.error).toContain('no port range for the session')
    expect(r.error).toContain(`every one of the ${RANGES} port ranges is held by a live tree`)
    expect(fake.calls()).toHaveLength(0)
    expect(existsSync(join(tree, 'session-env'))).toBe(false)
  })

  test('the builder\'s instructions name the range, and forbid a fixed port', () => {
    expect(PORTS_LINE).toContain(`$${PORT_FIRST_ENV}`)
    expect(PORTS_LINE).toContain(`$${PORT_LAST_ENV}`)
    expect(PORTS_LINE).toContain('Never fix one port in code or in a test.')
  })
})

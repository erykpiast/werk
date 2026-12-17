import { afterEach, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Harness, HarnessEvent, HarnessSession } from '@werk/harness-port'
import type { ProcessProbe, Runner, RunnerProcess } from '@werk/runner-port'
import { type AgentInput, runAgent } from './agent.ts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A session that the test drives by hand: it pushes events, and it records every answer, message and stop. */
function setup(probe: () => ProcessProbe = () => ({ ok: true, cpuMs: 1, processes: 1 })) {
  const dir = mkdtempSync(join(tmpdir(), 'werk-agent-'))
  dirs.push(dir)
  const queue: HarnessEvent[] = []
  let wake: (() => void) | undefined
  let closed = false
  const answers: { id: string; allow: boolean; message?: string }[] = []
  const sent: string[] = []
  const stats = { childrenStopped: 0, probes: 0 }
  const push = (event: HarnessEvent) => {
    queue.push(event)
    wake?.()
  }
  const proc: RunnerProcess = {
    pid: 0,
    alive: () => !closed,
    output: async function* () {},
    write: () => {},
    closeInput: () => {},
    stop: async () => {},
    exited: Promise.resolve(0),
    probe: async () => {
      stats.probes++
      return probe()
    },
    stopChildren: async () => {
      stats.childrenStopped++
    },
  }
  const session: HarnessSession = {
    async *events() {
      for (;;) {
        const next = queue.shift()
        if (next) yield next
        else if (closed) {
          yield { type: 'end', ok: false, costUsd: null, exited: true, error: 'was stopped' }
          return
        } else await new Promise<void>((resolve) => (wake = resolve))
      }
    },
    send: (message) => void sent.push(message),
    answer: (id, allow, options) => void answers.push({ id, allow, ...(options?.message === undefined ? {} : { message: options.message }) }),
    interrupt: () => {},
    stop: async () => {
      closed = true
      wake?.()
    },
  }
  const harness: Harness = {
    name: 'fake',
    capabilities: { resume: false, permissionAsks: true, partialMessages: true, cost: false },
    start: async (_options, runner: Runner) => {
      await runner.start({ cmd: ['agent'], cwd: dir, env: {} })
      return session
    },
  }
  const runner: Runner = { start: async () => proc }
  const log = join(dir, 'session.jsonl')
  const run = (overrides: Partial<AgentInput> & { classify?: (prompt: string) => Promise<string | undefined> }) =>
    runAgent({
      harness,
      runner,
      cwd: dir,
      prompt: 'go',
      env: {},
      tag: 't',
      log,
      signal: new AbortController().signal,
      overseer: {
        brief: 'build the thing',
        silenceMs: 150,
        capMs: 10_000,
        tickMs: 10,
        classify: overrides.classify ?? (async () => undefined),
      },
      ...overrides,
    })
  const lines = () =>
    readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>)
  return { push, answers, sent, stats, run, lines }
}

const call = (id: string, name = 'Bash'): HarnessEvent => ({ type: 'tool_call', id, name, input: { command: 'make test' } })
const ask = (id: string): HarnessEvent => ({ type: 'ask', id, tool: 'Bash', input: { command: 'curl x' } })
const end: HarnessEvent = { type: 'end', ok: true, costUsd: 0.5 }

test('an ask that the classifier allows is answered allow, and the answer goes into the session log', async () => {
  const t = setup()
  const prompts: string[] = []
  const done = t.run({
    classify: async (prompt) => {
      prompts.push(prompt)
      return 'ALLOW: the ticket needs the download'
    },
  })
  t.push({ type: 'session', sessionId: 's' })
  t.push(ask('a1'))
  await Bun.sleep(40)
  t.push(end)
  const result = await done
  expect(result.ok).toBe(true)
  expect(t.answers).toEqual([{ id: 'a1', allow: true }])
  expect(prompts[0]).toContain('build the thing')
  expect(t.lines().find((l) => l.act === 'ask')).toMatchObject({ allow: true, comment: 'the ticket needs the download' })
})

test('an ask with no verdict is denied with a comment, and a denial carries the reason', async () => {
  const t = setup()
  const done = t.run({ classify: async () => undefined })
  t.push(ask('a1'))
  t.push(ask('a2'))
  await Bun.sleep(40)
  t.push(end)
  await done
  expect(t.answers.map((a) => a.allow)).toEqual([false, false])
  expect(t.answers[0]?.message).toContain('no verdict means deny')
  const denied = setup()
  const second = denied.run({ classify: async () => 'DENY: it reads a secret' })
  denied.push(ask('a1'))
  await Bun.sleep(40)
  denied.push(end)
  await second
  expect(denied.answers[0]?.message).toContain('it reads a secret')
})

test('a session without an overseer refuses every ask', async () => {
  const t = setup()
  const done = t.run({ overseer: undefined })
  t.push(ask('a1'))
  await Bun.sleep(20)
  t.push(end)
  await done
  expect(t.answers[0]).toMatchObject({ allow: false })
})

test('a session that is silent for longer than the limit is cancelled, and a streamed piece of text keeps it armed', async () => {
  const t = setup()
  const done = t.run({})
  t.push({ type: 'session', sessionId: 's' })
  for (let i = 0; i < 6; i++) {
    await Bun.sleep(40)
    t.push({ type: 'delta', id: 'b', text: 'x' })
  }
  const result = await done
  expect(result.ok).toBe(false)
  expect(result.ended?.why).toBe('silent')
  expect(t.lines().some((l) => l.type === 'delta')).toBe(false)
  expect(t.lines().find((l) => l.act === 'cancel-session')).toMatchObject({ why: 'silent' })
})

test('before the first event the silence clock does not run', async () => {
  const t = setup()
  const done = t.run({})
  await Bun.sleep(300)
  t.push(end)
  expect((await done).ended).toBeUndefined()
})

test('a call whose process stays flat is cancelled, and the agent receives the cancel with the evidence', async () => {
  const t = setup()
  const done = t.run({})
  t.push(call('c1'))
  await Bun.sleep(400)
  t.push({ type: 'tool_result', id: 'c1', text: 'cancelled', error: true })
  t.push(end)
  const result = await done
  expect(result.ok).toBe(true)
  expect(t.stats.childrenStopped).toBeGreaterThan(0)
  expect(t.sent[0]).toContain('cancelled your Bash call')
  expect(t.sent[0]).toContain('CPU time')
  expect(t.lines().find((l) => l.act === 'cancel-call')).toMatchObject({ id: 'c1' })
})

test('a failed probe cancels nothing, and the pass records its samples and failed samples', async () => {
  const t = setup(() => ({ ok: false, error: 'ps failed' }))
  const done = t.run({})
  t.push(call('c1'))
  await Bun.sleep(400)
  t.push(end)
  const result = await done
  expect(result.ended).toBeUndefined()
  expect(t.stats.childrenStopped).toBe(0)
  expect(result.failedSamples).toBeGreaterThan(0)
  expect(result.samples).toBe(result.failedSamples as number)
  expect(t.lines().some((l) => l.act === 'probe-failed')).toBe(true)
})

test('a looping verdict cancels the session with its reason', async () => {
  const t = setup()
  const done = t.run({
    overseer: { brief: 'b', silenceMs: 10_000, capMs: 10_000, loopEveryMs: 60, tickMs: 10, classify: async () => 'LOOPING: the same edit again' },
  })
  t.push(call('c1'))
  t.push({ type: 'tool_result', id: 'c1', text: 'ok', error: false })
  const result = await done
  expect(result.ended).toEqual({ why: 'looping', detail: 'the same edit again' })
})

test('a not-looping verdict extends the cap three times, and the session ends at four caps', async () => {
  const t = setup()
  const started = Date.now()
  const done = t.run({
    overseer: { brief: 'b', silenceMs: 10_000, capMs: 100, loopEveryMs: 30, tickMs: 10, classify: async () => 'NOT LOOPING: it moves on' },
  })
  t.push(call('c1'))
  t.push({ type: 'tool_result', id: 'c1', text: 'ok', error: false })
  const result = await done
  const took = Date.now() - started
  expect(result.ended?.why).toBe('cap')
  expect(took).toBeGreaterThanOrEqual(380)
})

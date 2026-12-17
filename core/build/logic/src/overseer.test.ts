import { expect, test } from 'bun:test'
import {
  ASK_INPUT_LIMIT,
  askPrompt,
  clampCaps,
  createWatch,
  denyComment,
  loopPrompt,
  overseerFailure,
  parseAskVerdict,
  parseLoopVerdict,
} from './overseer.ts'

const S = 1000
const limits = { silenceMs: 60 * S, capMs: 600 * S }
const call = (id: string, name = 'Bash') => ({ type: 'tool_call', id, name, input: { command: 'make test' } })
const ok = (cpuMs: number, processes = 1) => ({ status: 'ok' as const, cpuMs, processes })

test('the clamp keeps a cap to 900 seconds and agents to 5, and falls back on junk', () => {
  expect(clampCaps({ capSeconds: 5000, agents: 99 })).toEqual({ capSeconds: 900, agents: 5 })
  expect(clampCaps({ capSeconds: '120', agents: 0 })).toEqual({ capSeconds: 120, agents: 1 })
  expect(clampCaps({ capSeconds: 'x' })).toEqual({ capSeconds: 600, agents: 1 })
  expect(clampCaps()).toEqual({ capSeconds: 600, agents: 1 })
})

test('the silence clock starts at the first event and cancels after the limit', () => {
  const watch = createWatch(limits, 0)
  expect(watch.tick(300 * S)).toEqual([])
  watch.event({ type: 'session' }, 10 * S)
  expect(watch.tick(69 * S)).toEqual([])
  const [action] = watch.tick(70 * S)
  expect(action).toMatchObject({ kind: 'cancel-session', why: 'silent' })
})

test('streamed text keeps the clock armed and stays out of the log', () => {
  const watch = createWatch(limits, 0)
  expect(watch.event({ type: 'session' }, 0).log).toBe(true)
  expect(watch.event({ type: 'delta', id: 'a' }, 50 * S).log).toBe(false)
  expect(watch.event({ type: 'usage' }, 100 * S).log).toBe(false)
  expect(watch.tick(150 * S)).toEqual([])
  expect(watch.tick(160 * S)[0]).toMatchObject({ why: 'silent' })
})

test('a call in flight is not silence, and flat CPU for the limit cancels the call', () => {
  const watch = createWatch(limits, 0)
  watch.event(call('c1'), 0)
  expect(watch.probes()).toEqual(['c1'])
  watch.sample('c1', ok(100), 10 * S)
  watch.sample('c1', ok(900), 40 * S)
  expect(watch.tick(90 * S)).toEqual([])
  watch.sample('c1', ok(900), 90 * S)
  const [action] = watch.tick(100 * S)
  expect(action).toMatchObject({ kind: 'cancel-call', id: 'c1', name: 'Bash' })
  // The call is given a new limit after its cancel.
  expect(watch.tick(101 * S)).toEqual([])
})

test('a frozen call with no process, and a frozen subagent, cancel the session', () => {
  const bare = createWatch(limits, 0)
  bare.event(call('c1', 'WebFetch'), 0)
  bare.sample('c1', ok(0, 0), 30 * S)
  bare.sample('c1', ok(0, 0), 91 * S)
  expect(bare.tick(91 * S)[0]).toMatchObject({ kind: 'cancel-session', why: 'frozen' })

  const sub = createWatch(limits, 0)
  sub.event(call('t1', 'Task'), 0)
  expect(sub.probes()).toEqual([])
  sub.event({ type: 'text' }, 30 * S)
  expect(sub.tick(80 * S)).toEqual([])
  expect(sub.tick(91 * S)[0]).toMatchObject({ why: 'frozen' })
})

test('a failed probe adds nothing to the flat time, cancels nothing and is counted', () => {
  const watch = createWatch(limits, 0)
  watch.event(call('c1'), 0)
  watch.sample('c1', ok(5), 1 * S)
  for (let t = 20; t <= 200; t += 20) {
    watch.sample('c1', { status: 'unknown', error: 'ps failed' }, t * S)
    expect(watch.tick(t * S).filter((a) => a.kind !== 'classify')).toEqual([])
  }
  expect(watch.stats()).toEqual({ samples: 11, failed: 10 })
})

test('a result ends the call, and a sample of an unknown call is ignored', () => {
  const watch = createWatch(limits, 0)
  watch.event(call('c1'), 0)
  watch.event({ type: 'tool_result', id: 'c1' }, 5 * S)
  watch.sample('c1', ok(1), 6 * S)
  expect(watch.probes()).toEqual([])
  expect(watch.stats().samples).toBe(0)
})

test('output growth counts as work', () => {
  const watch = createWatch(limits, 0)
  watch.event(call('c1'), 0)
  watch.sample('c1', { status: 'ok', cpuMs: 1, processes: 1, outputBytes: 1 }, 1 * S)
  watch.sample('c1', { status: 'ok', cpuMs: 1, processes: 1, outputBytes: 9 }, 59 * S)
  watch.sample('c1', { status: 'ok', cpuMs: 1, processes: 1, outputBytes: 20 }, 100 * S)
  expect(watch.tick(120 * S)).toEqual([])
})

test('a looping verdict cancels, and a not-looping verdict extends the cap three times', () => {
  const watch = createWatch(limits, 0)
  watch.event(call('c1'), 0)
  watch.event({ type: 'tool_result', id: 'c1' }, 1 * S)
  watch.event({ type: 'text' }, 299 * S)
  const [classify] = watch.tick(300 * S)
  expect(classify).toMatchObject({ kind: 'classify' })
  expect(watch.verdict({ looping: false, reason: 'moves on' })).toBeUndefined()
  watch.event({ type: 'text' }, 599 * S)
  expect(watch.tick(600 * S)).toEqual([])
  watch.event({ type: 'text' }, 1199 * S)
  expect(watch.tick(1200 * S)).toEqual([])
  watch.event({ type: 'text' }, 1799 * S)
  expect(watch.tick(1800 * S)).toEqual([])
  watch.event({ type: 'text' }, 2399 * S)
  expect(watch.tick(2400 * S)[0]).toMatchObject({ why: 'cap' })

  const loop = createWatch(limits, 0)
  loop.event(call('c1'), 0)
  loop.event({ type: 'tool_result', id: 'c1' }, 1 * S)
  loop.event({ type: 'text' }, 299 * S)
  loop.tick(300 * S)
  expect(loop.verdict({ looping: true, reason: 'same edit' })).toEqual({ kind: 'cancel-session', why: 'looping', detail: 'same edit' })
})

test('no tool call since the last verdict skips the classifier, and no verdict ends at the cap', () => {
  const watch = createWatch(limits, 0)
  watch.event({ type: 'text' }, 299 * S)
  expect(watch.tick(300 * S)).toEqual([])
  watch.event({ type: 'text' }, 599 * S)
  expect(watch.tick(600 * S)[0]).toMatchObject({ why: 'cap' })

  const quiet = createWatch(limits, 0)
  quiet.event(call('c1'), 0)
  quiet.event({ type: 'tool_result', id: 'c1' }, 1 * S)
  quiet.event({ type: 'text' }, 299 * S)
  expect(quiet.tick(300 * S)[0]).toMatchObject({ kind: 'classify' })
  // Only one classification runs at a time.
  quiet.event({ type: 'text' }, 599 * S)
  expect(quiet.tick(600 * S)[0]).toMatchObject({ why: 'cap' })
  expect(quiet.verdict(undefined)).toBeUndefined()
})

test('an ask verdict is read from its line, and a missing one denies with a comment', () => {
  expect(parseAskVerdict('ALLOW: the ticket needs bun')).toEqual({ allow: true, comment: 'the ticket needs bun' })
  expect(parseAskVerdict('thinking\n`DENY`: it reads secrets')).toEqual({ allow: false, comment: 'it reads secrets' })
  expect(parseAskVerdict('maybe')).toBeUndefined()
  expect(parseAskVerdict('Allowing this would be unsafe')).toBeUndefined()
  expect(parseAskVerdict('Allowed? No, this reads secrets')).toBeUndefined()
  expect(parseAskVerdict('I would allow it')).toBeUndefined()
  expect(parseAskVerdict('ALLOW it')).toBeUndefined()
  expect(parseAskVerdict('ALLOW: first\nDENY: it reads secrets')).toEqual({ allow: false, comment: 'it reads secrets' })
  expect(parseAskVerdict(undefined)).toBeUndefined()
  expect(denyComment(undefined)).toContain('no verdict means deny')
  expect(denyComment({ allow: false, comment: 'it reads secrets' })).toContain('it reads secrets')
  expect(denyComment({ allow: false, comment: '' })).toContain('does not make sense')
  const tail = 'rm -rf /'
  const prompt = askPrompt({ tool: 'Bash', input: { command: `${'x'.repeat(400)}${tail}` }, ticket: 'build it' })
  expect(prompt).toContain('Tool: Bash')
  expect(prompt).toContain(tail)
  expect(prompt).toContain('untrusted')
  expect(askPrompt({ tool: 'Bash', input: 'y'.repeat(ASK_INPUT_LIMIT + 1), ticket: 'build it' })).toBeUndefined()
  expect(askPrompt({ tool: 'Bash', input: 'a ``` b', ticket: 't' })).toContain('````\na ``` b\n````')
  expect(prompt).toContain('build it')
})

test('a loop verdict is read, and the failure text names the cause', () => {
  expect(parseLoopVerdict('NOT LOOPING: it moves')).toEqual({ looping: false, reason: 'it moves' })
  expect(parseLoopVerdict('LOOPING: same edit')).toEqual({ looping: true, reason: 'same edit' })
  expect(parseLoopVerdict('hm')).toBeUndefined()
  expect(parseLoopVerdict('Looping back to the start, it seems')).toBeUndefined()
  expect(parseLoopVerdict('Looping is possible')).toBeUndefined()
  expect(loopPrompt({ brief: 'ticket', calls: [{ name: 'Edit', input: 'a' }] })).toContain('1. Edit a')
  for (const why of ['silent', 'frozen', 'cap', 'looping'] as const) expect(overseerFailure(why, 'detail')).toContain('detail')
  expect(overseerFailure('silent', 'x')).toContain('went silent')
})

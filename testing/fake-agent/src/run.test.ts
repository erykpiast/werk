import { afterEach, beforeEach, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FAKE_AGENT_BIN, readRecords, recordPathFor, type Script } from './index.ts'

let dir: string
let work: string
let scriptPath: string

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'werk-fake-')))
  work = join(dir, 'work')
  mkdirSync(work)
  scriptPath = join(dir, 'script.json')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const writeScript = (script: Script) => writeFileSync(scriptPath, JSON.stringify(script))
const user = (text: string) => `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } })}\n`
const answer = (id: string, behavior: 'allow' | 'deny') =>
  `${JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: id, response: { behavior } } })}\n`

async function launch(opts: { role?: string; script?: boolean; input?: string[]; keepOpen?: boolean; args?: string[] }) {
  const env: Record<string, string> = { PATH: process.env.PATH ?? '' }
  if (opts.role) env.WERK_ROLE = opts.role
  if (opts.script !== false) env.WERK_FAKE_SCRIPT = scriptPath
  const proc = Bun.spawn([join(FAKE_AGENT_BIN, 'claude'), ...(opts.args ?? [])], { cwd: work, env, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' })
  for (const line of opts.input ?? []) proc.stdin.write(line)
  proc.stdin.flush()
  if (!opts.keepOpen) proc.stdin.end()
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
  return {
    out: out
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l)),
    err,
    code,
  }
}

test('a launch with no script fails at once and names the script setting', async () => {
  const result = await launch({ role: 'chat', script: false })
  expect(result.code).toBe(2)
  expect(result.err).toContain('WERK_FAKE_SCRIPT is not set')
})

test('a launch with no role fails at once and names the role setting', async () => {
  writeScript({ roles: { chat: { replies: [[]] } } })
  const result = await launch({})
  expect(result.code).toBe(2)
  expect(result.err).toContain('WERK_ROLE is not set')
  expect(readRecords(scriptPath)).toEqual([])
})

test('a script that cannot be read fails the launch and names the file', async () => {
  const result = await launch({ role: 'chat' })
  expect(result.code).toBe(2)
  expect(result.err).toContain(scriptPath)
})

test('a role that is not in the script fails the launch and names the role', async () => {
  writeScript({ roles: { chat: { replies: [[]] } } })
  const result = await launch({ role: 'builder', input: [user('go')] })
  expect(result.code).toBe(3)
  expect(result.err).toContain('no role builder')
})

test('a non-chat role plays the reply of its launch number and exits with the script code', async () => {
  writeScript({ roles: { builder: { replies: [[{ event: { n: 1 } }], [{ event: { n: 2 } }, { event: { n: 3 } }]], exit: 7 } } })
  const first = await launch({ role: 'builder', input: [user('one')] })
  expect(first.out).toEqual([{ n: 1 }])
  expect(first.code).toBe(7)
  const second = await launch({ role: 'builder', input: [user('two')], args: ['-p', 'x'] })
  expect(second.out).toEqual([{ n: 2 }, { n: 3 }])
  const third = await launch({ role: 'builder', input: [user('three')] })
  expect(third.code).toBe(3)
  expect(third.err).toContain('role builder has 2 replies and launch 3 has none')
})

test('every launch and message is recorded beside the script with its role and arguments', async () => {
  writeScript({ roles: { builder: { replies: [[], []] } } })
  await launch({ role: 'builder', input: [user('first')], args: ['--flag'] })
  await launch({ role: 'builder', input: [user('second')] })
  const records = readRecords(scriptPath)
  expect(records.map((r) => [r.kind, r.role, r.launch, r.text ?? r.args])).toEqual([
    ['launch', 'builder', 1, ['--flag']],
    ['message', 'builder', 1, 'first'],
    ['launch', 'builder', 2, []],
    ['message', 'builder', 2, 'second'],
  ])
})

test('a chat agent plays one reply per message and ends when its input closes', async () => {
  writeScript({ roles: { chat: { replies: [[{ event: { a: 1 } }], [{ event: { b: 2 } }]] } } })
  const result = await launch({ role: 'chat', input: [user('m1'), user('m2')] })
  expect(result.out).toEqual([{ a: 1 }, { b: 2 }])
  expect(result.code).toBe(0)
})

test('a chat message with no reply left fails and says how many replies the role has', async () => {
  writeScript({ roles: { chat: { replies: [[]] } } })
  const result = await launch({ role: 'chat', input: [user('m1'), user('m2')] })
  expect(result.code).toBe(3)
  expect(result.err).toContain('role chat has 1 replies and message 2 has none')
})

test('an edit step writes a file relative to the starting folder', async () => {
  writeScript({ roles: { builder: { replies: [[{ edit: { path: 'sub/a.txt', content: 'hello' } }]] } } })
  expect((await launch({ role: 'builder', input: [user('go')] })).code).toBe(0)
  expect(readFileSync(join(work, 'sub/a.txt'), 'utf8')).toBe('hello')
})

test('an edit that leaves the starting folder fails the launch and writes nothing, not even the earlier steps', async () => {
  writeScript({
    roles: {
      builder: {
        replies: [[{ edit: { path: 'ok.txt', content: 'x' } }, { event: { printed: true } }, { edit: { path: '../escape.txt', content: 'x' } }]],
      },
    },
  })
  const result = await launch({ role: 'builder', input: [user('go')] })
  expect(result.code).toBe(4)
  expect(result.out).toEqual([])
  expect(existsSync(join(work, 'ok.txt'))).toBe(false)
  expect(existsSync(join(dir, 'escape.txt'))).toBe(false)
})

test('an edit through a link that points outside fails, also when the link target does not exist yet', async () => {
  const outside = join(dir, 'outside')
  mkdirSync(outside)
  symlinkSync(outside, join(work, 'dirlink'))
  symlinkSync(join(outside, 'later.txt'), join(work, 'filelink'))
  for (const path of ['dirlink/x.txt', 'filelink']) {
    writeScript({ roles: { builder: { replies: [[{ edit: { path, content: 'x' } }]] } } })
    rmSync(`${scriptPath}.launches.jsonl`, { force: true })
    rmSync(`${scriptPath}.claims`, { recursive: true, force: true })
    expect((await launch({ role: 'builder', input: [user('go')] })).code).toBe(4)
  }
  expect(existsSync(join(outside, 'x.txt'))).toBe(false)
  expect(existsSync(join(outside, 'later.txt'))).toBe(false)
})

test('an ask prints the request and plays the next steps at once, and an unanswered ask is denied when the input closes', async () => {
  writeScript({ roles: { builder: { replies: [[{ ask: { id: 'q1', tool: 'Bash', input: { command: 'ls' } } }, { event: { after: 'ask' } }]] } } })
  const result = await launch({ role: 'builder', input: [user('go')] })
  expect(result.out[0]).toMatchObject({ type: 'control_request', request_id: 'q1' })
  expect(result.out[1]).toEqual({ after: 'ask' })
  expect(result.out[2].message.content[0]).toMatchObject({ tool_use_id: 'q1', is_error: true })
})

test('an answer settles an ask as a tool result with the ask id, and an allow is not an error', async () => {
  writeScript({ roles: { builder: { replies: [[{ ask: { id: 'q1', tool: 'Bash' } }, { ask: { id: 'q2', tool: 'Bash' } }]] } } })
  const result = await launch({ role: 'builder', input: [user('go'), answer('q1', 'allow'), answer('q2', 'deny')] })
  const results = result.out.filter((e) => e.type === 'user').map((e) => e.message.content[0])
  expect(results).toMatchObject([
    { tool_use_id: 'q1', is_error: false },
    { tool_use_id: 'q2', is_error: true },
  ])
})

test('an ask of a chat agent stays open across the reply and settles from a later answer', async () => {
  writeScript({ roles: { chat: { replies: [[{ ask: { id: 'q1', tool: 'Bash' } }], [{ event: { second: true } }]] } } })
  const result = await launch({ role: 'chat', input: [user('m1'), answer('q1', 'allow'), user('m2')] })
  expect(result.out.map((e) => e.type ?? Object.keys(e)[0])).toEqual(['control_request', 'user', 'second'])
})

test('an open ask of a chat agent is denied when its input closes', async () => {
  writeScript({ roles: { chat: { replies: [[{ ask: { id: 'q1', tool: 'Bash' } }]] } } })
  const result = await launch({ role: 'chat', input: [user('m1')] })
  expect(result.out[1].message.content[0]).toMatchObject({ tool_use_id: 'q1', is_error: true })
})

test('a crash step exits at once with its code and no result, leaving an open ask unsettled', async () => {
  writeScript({ roles: { builder: { replies: [[{ ask: { id: 'q1', tool: 'Bash' } }, { crash: 9 }, { event: { never: true } }]] } } })
  const result = await launch({ role: 'builder', input: [user('go')], keepOpen: true })
  expect(result.code).toBe(9)
  expect(result.out).toHaveLength(1)
  expect(result.out[0].type).toBe('control_request')
})

test('a non-chat launch whose input closes before any message fails', async () => {
  writeScript({ roles: { builder: { replies: [[]] } } })
  const result = await launch({ role: 'builder' })
  expect(result.code).toBe(5)
})

test('a stderr step writes to the error output, and a chat reply is counted by message across launches', async () => {
  writeScript({ roles: { chat: { replies: [[{ stderr: 'No conversation found' }, { crash: 1 }], [{ event: { b: 2 } }]] } } })
  const first = await launch({ role: 'chat', input: [user('m1')] })
  expect(first.err).toContain('No conversation found')
  expect(first.code).toBe(1)
  const second = await launch({ role: 'chat', input: [user('m1 again')] })
  expect(second.out).toEqual([{ b: 2 }])
})

test('an await step holds the reply until its ask is answered, and the answer is recorded with its message', async () => {
  writeScript({ roles: { chat: { replies: [[{ ask: { id: 'q1', tool: 'Bash' } }, { await: 'q1' }, { event: { after: 'answer' } }]] } } })
  const denial = `${JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: 'q1', response: { behavior: 'deny', message: 'For "Q?": a' } } })}\n`
  const result = await launch({ role: 'chat', input: [user('m1'), denial] })
  expect(result.out.map((e) => e.type ?? Object.keys(e)[0])).toEqual(['control_request', 'user', 'after'])
  expect(result.out[1].message.content[0]).toMatchObject({ tool_use_id: 'q1', content: 'For "Q?": a', is_error: true })
  expect(readRecords(scriptPath).find((r) => r.kind === 'answer')).toMatchObject({ ask: 'q1', allow: false, text: 'For "Q?": a' })
})

const interrupt = () => `${JSON.stringify({ type: 'control_request', request_id: 'i1', request: { subtype: 'interrupt' } })}\n`

test('an interrupt during a wait ends the reply with an error result, and the next message gets the next reply', async () => {
  writeScript({
    roles: {
      chat: {
        replies: [
          [{ event: { type: 'system', subtype: 'init', session_id: 's1' } }, { wait: 20_000 }, { event: { type: 'system', subtype: 'never' } }],
          [{ event: { type: 'system', subtype: 'second' } }],
        ],
      },
    },
  })
  const result = await launch({ role: 'chat', input: [user('m1'), interrupt(), user('m2')] })
  expect(result.code).toBe(0)
  expect(result.out.map((o) => o.subtype)).toEqual(['init', 'error_during_execution', 'second'])
  expect(result.out[1]).toMatchObject({ type: 'result', is_error: true })
})

test('a wait that nothing interrupts plays out, and a closed input does not end it early', async () => {
  writeScript({ roles: { chat: { replies: [[{ wait: 60 }, { event: { type: 'system', subtype: 'late' } }]] } } })
  const started = Date.now()
  const result = await launch({ role: 'chat', input: [user('m1')] })
  expect(result.out.map((o) => o.subtype)).toEqual(['late'])
  expect(Date.now() - started).toBeGreaterThanOrEqual(60)
})

test('a run step runs a command in the work folder with the agent environment and records its exit code and output', async () => {
  writeScript({
    roles: { builder: { replies: [[{ run: 'echo "$WERK_ROLE in $(basename "$PWD")"; echo oops 1>&2; exit 4' }, { event: { type: 'result' } }]] } },
  })
  await launch({ role: 'builder', input: [user('go')] })
  const records = readRecords(scriptPath)
  expect(records.find((r) => r.kind === 'run')).toMatchObject({ code: 4, text: 'builder in work\noops\n' })
  expect(records.find((r) => r.kind === 'launch')?.env).toEqual({ WERK_ROLE: 'builder', WERK_FAKE_SCRIPT: scriptPath })
})

test('a record that a launch is still writing is not read yet, so a poll never fails on half a line', () => {
  const record = { kind: 'launch', role: 'chat', launch: 1, at: '2026-01-01T00:00:00.000Z' } as const
  writeFileSync(recordPathFor(scriptPath), `${JSON.stringify(record)}\n{"kind":"mess`)
  expect(readRecords(scriptPath)).toEqual([record])
})

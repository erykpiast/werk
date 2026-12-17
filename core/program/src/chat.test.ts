import { afterEach, beforeEach, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChatUpdate } from '@werk/chat'
import { createClaudeCodeHarness } from '@werk/harness-claude-code'
import { type Script, readRecords, type Step } from '@werk/fake-agent'
import { type Core, startCore } from './core.ts'
import { createMap, mapPaths } from './mapfolder.ts'
import { serve, testPorts, tmpProject } from './testkit.ts'
import { EVENTS_PATH, parseFrames } from '@werk/wire'
import { call, WireError } from './wire-client.ts'

let scratch: string
let scriptPath: string
let dir: string
const cleanups: (() => void | Promise<void>)[] = []

beforeEach(async () => {
  scratch = realpathSync(mkdtempSync(join(tmpdir(), 'werk-chat-')))
  scriptPath = join(scratch, 'script.json')
  process.env.WERK_FAKE_SCRIPT = scriptPath
  const project = tmpProject('shop')
  dir = project.dir
  cleanups.push(
    project.dispose,
    () => rmSync(scratch, { recursive: true, force: true }),
    () => void delete process.env.WERK_FAKE_SCRIPT,
  )
  await createMap(dir)
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

const play = (...replies: Step[][]) => writeFileSync(scriptPath, JSON.stringify({ roles: { chat: { replies } } } satisfies Script))
const init = (id: string): Step => ({ event: { type: 'system', subtype: 'init', session_id: id } })
const stream = (event: unknown): Step => ({ event: { type: 'stream_event', event } })
const assistant = (id: string, content: unknown): Step => ({ event: { type: 'assistant', message: { id, content: [content] } } })
const result = (): Step => ({ event: { type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.25, duration_ms: 1500 } })

/** A turn that streams a text block, runs a tool, and ends. */
const richReply = (session = 's1'): Step[] => [
  init(session),
  stream({ type: 'message_start', message: { id: 'm1' } }),
  stream({ type: 'content_block_start', index: 0, content_block: { type: 'text' } }),
  stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'hel' } }),
  stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'lo' } }),
  stream({ type: 'message_delta', usage: { output_tokens: 7 } }),
  assistant('m1', { type: 'text', text: 'hello' }),
  assistant('m2', { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }),
  { event: { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'a.txt' }] } } },
  result(),
]

async function open(chat: { fresh?: boolean; allow?: string[] } = {}): Promise<Core> {
  const core = await startCore({ root: dir, ports: testPorts(), chat })
  cleanups.push(() => core.stop())
  return core
}

/** Collects the live updates of the core until one satisfies the stop test. `ready` resolves once the stream is open. */
function watch(core: Core, done: (update: ChatUpdate) => boolean) {
  const abort = new AbortController()
  const updates: ChatUpdate[] = []
  let open: () => void = () => {}
  const ready = new Promise<void>((resolve) => (open = resolve))
  const finished = (async () => {
    const response = await fetch(`${core.url}${EVENTS_PATH}`, { signal: abort.signal })
    const decoder = new TextDecoder()
    let pending = ''
    for await (const bytes of response.body as unknown as AsyncIterable<Uint8Array>) {
      open()
      const parsed = parseFrames(pending, decoder.decode(bytes, { stream: true }))
      pending = parsed.rest
      for (const frame of parsed.frames) {
        if (frame.event !== 'chat') continue
        const update = JSON.parse(frame.data) as ChatUpdate
        updates.push(update)
        if (done(update)) {
          abort.abort()
          return updates
        }
      }
    }
    return updates
  })().catch(() => updates)
  cleanups.push(() => abort.abort())
  return { updates, finished, ready }
}

const send = (core: Core, message: string, extra: { card?: string; conversation?: string } = {}) => call(core.url, 'chat.send', { message, ...extra })
const chatFile = () => join(mapPaths(dir).chat, 'chat.jsonl')
const readLog = () =>
  readFileSync(chatFile(), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, string>)

async function until(test: () => boolean, what: string) {
  for (let i = 0; i < 400; i++) {
    if (test()) return
    await Bun.sleep(25)
  }
  throw new Error(`timed out waiting for ${what}`)
}
const launches = () => readRecords(scriptPath).filter((r) => r.kind === 'launch')

test('a message starts the agent with the role chat, and its reply streams as tokens, a finished block and a turn end', async () => {
  play(richReply())
  const core = await open()
  const watching = watch(core, (u) => u.type === 'chat.turn_end')
  // The stream is open once its first chunk has arrived, so the first reply cannot be missed.
  await watching.ready
  await send(core, 'hello', { card: 'what' })
  const updates = await watching.finished

  expect(launches()).toHaveLength(1)
  expect(launches()[0]).toMatchObject({ role: 'chat' })
  expect(readRecords(scriptPath).find((r) => r.kind === 'message')?.text).toBe('The person has the card #what open.\n\nhello')
  const types = updates.map((u) => u.type)
  expect(types.indexOf('chat.token')).toBeLessThan(types.indexOf('chat.block'))
  expect(types.at(-1)).toBe('chat.turn_end')
  const tokens = updates.filter((u) => u.type === 'chat.token')
  expect(tokens.map((u) => u.text).join('')).toBe('hello')
  const block = updates.find((u) => u.type === 'chat.block')
  expect(block).toMatchObject({ conversation: 'chat', id: 'm1:0', kind: 'spoken', text: 'hello' })
  expect(tokens[0]).toMatchObject({ id: 'm1:0' })
  expect(updates.find((u) => u.type === 'chat.status' && u.state === 'writing')).toMatchObject({ conversation: 'chat', tokens: 0 })
  expect(updates.find((u) => u.type === 'chat.status' && u.tokens === 7)).toMatchObject({ conversation: 'chat', state: 'writing' })
  expect(updates.at(-1)).toEqual({ type: 'chat.turn_end', conversation: 'chat', ok: true, durationMs: 1500, costUsd: 0.25 })
})

test('the chat log holds the words, the finished block, each tool call and result, and no streamed token', async () => {
  play(richReply())
  const core = await open()
  const watching = watch(core, (u) => u.type === 'chat.turn_end')
  await watching.ready
  await send(core, 'hello', { card: 'what' })
  await watching.finished

  const log = readLog()
  expect(log.map((l) => [l.speaker, l.kind, l.text])).toEqual([
    ['person', 'tooling', 'The person has the card #what open.'],
    ['person', 'spoken', 'hello'],
    ['agent', 'spoken', 'hello'],
    ['agent', 'tool_call', 'Bash {"command":"ls"}'],
    ['agent', 'tool_result', 'a.txt'],
  ])
  // The lines were written before the agent named its session, and they carry the session it named.
  expect(new Set(log.map((l) => l.session))).toEqual(new Set(['s1']))
  expect(log.every((l) => typeof l.at === 'string' && l.at !== '')).toBe(true)

  const read = await call(core.url, 'chat.read', {})
  expect(read.conversation).toBe('chat')
  expect(read.messages.map((m) => m.text)).toEqual(log.map((l) => l.text ?? ''))
})

test('the lines of an agent that exits before it names a session are kept with an empty session', async () => {
  play([{ stderr: 'boom' }, { crash: 1 }])
  const core = await open()
  await send(core, 'hello')
  await until(() => existsSync(chatFile()), 'the chat log')
  expect(readLog().map((l) => [l.kind, l.text, l.session])).toEqual([['spoken', 'hello', '']])
})

test('a restart resumes the stored session, and the fresh flag starts a new one', async () => {
  play([init('s1'), result()], [init('s2'), result()], [init('s3'), result()])
  const first = await open()
  await send(first, 'one')
  await until(() => existsSync(join(mapPaths(dir).chat, 'chat.session')), 'the stored session')
  expect(readFileSync(join(mapPaths(dir).chat, 'chat.session'), 'utf8')).toBe('s1')
  await first.stop()

  const second = await open()
  await send(second, 'two')
  await until(() => launches().length === 2, 'the second launch')
  expect(launches()[0]?.args).not.toContain('--resume')
  expect(launches()[1]?.args?.join(' ')).toContain('--resume s1')
  await until(() => readFileSync(join(mapPaths(dir).chat, 'chat.session'), 'utf8') === 's2', 'the new session')
  await second.stop()

  const third = await open({ fresh: true })
  await send(third, 'three')
  await until(() => launches().length === 3, 'the third launch')
  expect(launches()[2]?.args).not.toContain('--resume')
})

test('a no-such-session message on a start with no stored session starts nothing again', async () => {
  play([{ stderr: 'No conversation found with session ID: stale' }, { crash: 1 }], [init('s9'), result()])
  const core = await open()
  await send(core, 'one')
  await until(() => launches().length === 1, 'the first launch')
  await Bun.sleep(300)
  expect(launches()).toHaveLength(1)
  expect(launches()[0]?.args).not.toContain('--resume')
})

test('the waiting message is sent again to a fresh session when the stored one does not exist', async () => {
  play([{ stderr: 'No conversation found with session ID: stale' }, { crash: 1 }], [init('s9'), result()])
  const paths = mapPaths(dir)
  const core = await open()
  const { mkdirSync } = await import('node:fs')
  mkdirSync(paths.chat, { recursive: true })
  writeFileSync(join(paths.chat, 'chat.session'), 'stale')
  await send(core, 'the waiting message')
  await until(() => launches().length === 2, 'the second launch')
  expect(launches()[0]?.args?.join(' ')).toContain('--resume stale')
  expect(launches()[1]?.args).not.toContain('--resume')
  const messages = readRecords(scriptPath).filter((r) => r.kind === 'message')
  expect(messages.map((m) => m.text)).toEqual(['the waiting message', 'the waiting message'])
  await until(
    () => existsSync(join(paths.chat, 'chat.session')) && readFileSync(join(paths.chat, 'chat.session'), 'utf8') === 's9',
    'the new session id',
  )
  // The person's words were written once, under the session of the fresh agent.
  await until(() => existsSync(chatFile()), 'the chat log')
  expect(readLog().map((l) => [l.text, l.session])).toEqual([['the waiting message', 's9']])
})

test('any other early exit keeps the stored id and sends nothing again', async () => {
  play([{ stderr: 'Not logged in' }, { crash: 1 }])
  const paths = mapPaths(dir)
  const core = await open()
  const { mkdirSync } = await import('node:fs')
  mkdirSync(paths.chat, { recursive: true })
  writeFileSync(join(paths.chat, 'chat.session'), 'keep-me')
  const watching = watch(core, (u) => u.type === 'chat.turn_end')
  await watching.ready
  await send(core, 'hello')
  const updates = await watching.finished
  await Bun.sleep(300)
  expect(readFileSync(join(paths.chat, 'chat.session'), 'utf8')).toBe('keep-me')
  expect(launches()).toHaveLength(1)
  expect(updates.at(-1)).toMatchObject({ type: 'chat.turn_end', ok: false })
  expect((updates.at(-1) as { error: string }).error).toContain('Not logged in')
})

test('a second message goes to the same live agent', async () => {
  play([init('s1'), assistant('m1', { type: 'text', text: 'one' }), result()], [assistant('m2', { type: 'text', text: 'two' }), result()])
  const core = await open()
  let ends = 0
  const watching = watch(core, (u) => u.type === 'chat.turn_end' && ++ends === 2)
  await watching.ready
  await send(core, 'first')
  await until(() => existsSync(chatFile()) && readLog().length === 2, 'the first reply')
  await send(core, 'second')
  await watching.finished
  expect(launches()).toHaveLength(1)
  await until(() => readLog().length === 4, 'four lines')
  expect(readLog().map((l) => l.text)).toEqual(['first', 'one', 'second', 'two'])
})

test('a name with a slash, two dots or a leading dot is refused before any file is read', async () => {
  const core = await open()
  for (const conversation of ['a/b', '../x', '..', 'a..b', '.hidden', 'a b']) {
    const sent = await call(core.url, 'chat.send', { message: 'x', conversation }).catch((e) => e)
    expect(sent).toBeInstanceOf(WireError)
    expect(sent.code).toBe('bad-request')
    const read = await call(core.url, 'chat.read', { conversation }).catch((e) => e)
    expect(read).toBeInstanceOf(WireError)
    expect(read.code).toBe('bad-request')
  }
  expect(existsSync(mapPaths(dir).chat)).toBe(false)
  expect(launches()).toHaveLength(0)
})

test('a send with no words, or without the server token, starts nothing', async () => {
  const core = await open()
  const empty = await call(core.url, 'chat.send', { message: '  ' }).catch((e) => e)
  expect(empty.code).toBe('bad-request')
  const badCard = await call(core.url, 'chat.send', { message: 'x', card: 4 as unknown as string }).catch((e) => e)
  expect(badCard.code).toBe('bad-request')
  const raw = await fetch(`${core.url}/api/chat.send`, { method: 'POST', body: JSON.stringify({ message: 'x' }) })
  expect(raw.status).toBe(403)
  expect(launches()).toHaveLength(0)
})

test('a conversation that has no log reads as empty, and an agent that cannot start is reported', async () => {
  const core = await open()
  expect((await call(core.url, 'chat.read', {})).messages).toEqual([])
  await core.stop()
  const missing = await startCore({
    root: dir,
    ports: testPorts(),
    chat: { harness: createClaudeCodeHarness({ command: join(scratch, 'no-such-agent') }) },
  })
  cleanups.push(() => missing.stop())
  const refused = await send(missing, 'hello').catch((e) => e)
  expect(refused).toBeInstanceOf(WireError)
  expect(refused.code).toBe('agent')
})

test('the serve verb takes the fresh and allow flags', async () => {
  const served = await serve(dir, ['--fresh', '--allow', 'Read,Grep'])
  cleanups.push(() => served.stop())
  expect((await call(served.url, 'chat.read', {})).messages).toEqual([])
})

const ask = (id: string, tool: string, input: unknown, extra: { reason?: string; suggestions?: unknown[] } = {}): Step => ({
  ask: { id, tool, input, ...extra },
})
const askLog = () =>
  readFileSync(mapPaths(dir).askLog, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>)
/** Waits until the core holds an open question, and returns it. */
async function openAsk(core: Core) {
  for (let i = 0; i < 400; i++) {
    const [first] = (await call(core.url, 'chat.asks', {})).asks
    if (first) return first
    await Bun.sleep(25)
  }
  throw new Error('timed out waiting for an open question')
}
const answers = () => readRecords(scriptPath).filter((r) => r.kind === 'answer')

test('an ask blocks the turn until an allow arrives, then the tool result comes through', async () => {
  play([
    init('s1'),
    ask('q1', 'Bash', { command: 'rm x' }, { reason: 'not on the list' }),
    { await: 'q1' },
    assistant('m1', { type: 'text', text: 'done' }),
    result(),
  ])
  const core = await open()
  const watching = watch(core, (u) => u.type === 'chat.turn_end')
  await watching.ready
  await send(core, 'go')
  await until(() => watching.updates.some((u) => u.type === 'chat.ask'), 'the question')
  expect(watching.updates.find((u) => u.type === 'chat.ask')).toEqual({
    type: 'chat.ask',
    conversation: 'chat',
    ask: { id: 'q1', conversation: 'chat', tool: 'Bash', input: { command: 'rm x' }, reason: 'not on the list', rules: [], directories: [] },
  })
  // The agent is blocked: nothing after the ask has played.
  await Bun.sleep(150)
  expect(watching.updates.some((u) => u.type === 'chat.turn_end' || (u.type === 'chat.block' && u.text === 'done'))).toBe(false)
  expect((await call(core.url, 'chat.asks', {})).asks.map((a) => a.id)).toEqual(['q1'])

  await call(core.url, 'chat.answer', { id: 'q1', decision: 'allow' })
  const updates = await watching.finished
  expect(updates.find((u) => u.type === 'chat.ask_closed')).toEqual({ type: 'chat.ask_closed', conversation: 'chat', id: 'q1', decision: 'allow' })
  expect(updates.find((u) => u.type === 'chat.block' && u.kind === 'tool_result')).toMatchObject({ text: 'ok' })
  expect(answers()).toMatchObject([{ ask: 'q1', allow: true }])
  expect((await call(core.url, 'chat.asks', {})).asks).toEqual([])
  expect(askLog()).toMatchObject([{ tool: 'Bash', call: { command: 'rm x' }, reason: 'not on the list', decision: 'allow', rules: [] }])
})

test('a second answer to the same question is refused, and an unknown question is not found', async () => {
  play([init('s1'), ask('q1', 'Bash', {}), { await: 'q1' }, result()])
  const core = await open()
  await send(core, 'go')
  await openAsk(core)
  await call(core.url, 'chat.answer', { id: 'q1', decision: 'deny' })
  const again = await call(core.url, 'chat.answer', { id: 'q1', decision: 'allow' }).catch((e) => e)
  expect(again).toBeInstanceOf(WireError)
  expect(again.code).toBe('closed')
  const unknown = await call(core.url, 'chat.answer', { id: 'nope', decision: 'allow' }).catch((e) => e)
  expect(unknown.code).toBe('not-found')
  expect(answers()).toHaveLength(1)
  expect(askLog()).toHaveLength(1)
  expect(askLog()[0]?.decision).toBe('deny')
})

test('always allow stores the suggested rule once, and a restarted agent is launched with it', async () => {
  const suggestions = [
    { type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'ls:*' }], behavior: 'allow', destination: 'localSettings' },
    { type: 'addDirectories', directories: ['/extra'], destination: 'localSettings' },
  ]
  play([init('s1'), ask('q1', 'Bash', { command: 'ls' }, { suggestions }), { await: 'q1' }, result()], [init('s2'), result()])
  const first = await open()
  await send(first, 'go')
  expect(await openAsk(first)).toMatchObject({ rules: ['Bash(ls:*)'], directories: ['/extra'] })
  await call(first.url, 'chat.answer', { id: 'q1', decision: 'always' })
  expect(answers()[0]).toMatchObject({ allow: true })
  expect(((answers()[0]?.permissions ?? []) as { destination: string }[]).map((p) => p.destination)).toEqual(['session', 'session'])
  expect(JSON.parse(readFileSync(mapPaths(dir).allow, 'utf8'))).toEqual({ chat: { rules: ['Bash(ls:*)'], directories: ['/extra'] } })
  expect(askLog()).toMatchObject([{ decision: 'always', rules: ['Bash(ls:*)'], directories: ['/extra'] }])
  await first.stop()

  const second = await open()
  await send(second, 'again')
  await until(() => launches().length === 2, 'the second launch')
  const args = launches()[1]?.args?.join(' ') ?? ''
  expect(args).toContain('Bash(ls:*)')
  expect(args).toContain('--add-dir /extra')
})

test('always allow with no suggested rule is refused and the question stays open', async () => {
  play([init('s1'), ask('q1', 'Bash', {}), { await: 'q1' }, result()])
  const core = await open()
  await send(core, 'go')
  await openAsk(core)
  const refused = await call(core.url, 'chat.answer', { id: 'q1', decision: 'always' }).catch((e) => e)
  expect(refused.code).toBe('bad-request')
  expect((await call(core.url, 'chat.asks', {})).asks).toHaveLength(1)
  expect(existsSync(mapPaths(dir).allow)).toBe(false)
})

test('a broken allow file counts as no choices', async () => {
  play([init('s1'), result()])
  writeFileSync(mapPaths(dir).allow, '{broken')
  const core = await open()
  await send(core, 'go')
  await until(() => launches().length === 1, 'the launch')
  expect(launches()[0]?.args).not.toContain('--add-dir')
})

test('a question answered with two picks reaches the agent as one line, and the ask log records answer', async () => {
  const questions = {
    questions: [
      {
        question: 'Which colours?',
        header: 'Colours',
        multiSelect: true,
        options: [
          { label: 'Red', description: 'r' },
          { label: 'Blue', description: 'b' },
        ],
      },
    ],
  }
  play([init('s1'), ask('q1', 'AskUserQuestion', questions), { await: 'q1' }, result()])
  const core = await open()
  await send(core, 'go')
  await openAsk(core)
  const refused = await call(core.url, 'chat.answer', { id: 'q1', decision: 'answer' }).catch((e) => e)
  expect(refused.code).toBe('bad-request')
  await call(core.url, 'chat.answer', { id: 'q1', decision: 'answer', answers: [{ question: 'Which colours?', picks: ['Red', 'Blue'] }] })
  await until(() => answers().length === 1, 'the answer')
  expect(answers()[0]).toMatchObject({ allow: false, text: 'For "Which colours?": Red, Blue' })
  expect(askLog()).toMatchObject([{ tool: 'AskUserQuestion', call: questions, decision: 'answer' }])
})

test('an agent that exits closes its open questions for every page', async () => {
  play([init('s1'), ask('q1', 'Bash', {}), { crash: 1 }])
  const core = await open()
  const watching = watch(core, (u) => u.type === 'chat.ask_closed')
  await watching.ready
  await send(core, 'go')
  const updates = await watching.finished
  expect(updates.at(-1)).toMatchObject({ type: 'chat.ask_closed', id: 'q1', decision: 'expired' })
  expect((await call(core.url, 'chat.asks', {})).asks).toEqual([])
  const late = await call(core.url, 'chat.answer', { id: 'q1', decision: 'allow' }).catch((e) => e)
  expect(late.code).toBe('closed')
  expect(existsSync(mapPaths(dir).askLog)).toBe(false)
})

test('an answer without the server token is refused', async () => {
  const core = await open()
  const raw = await fetch(`${core.url}/api/chat.answer`, { method: 'POST', body: JSON.stringify({ id: 'q1', decision: 'allow' }) })
  expect(raw.status).toBe(403)
})

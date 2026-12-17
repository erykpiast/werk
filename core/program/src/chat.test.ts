import { afterEach, beforeEach, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChatUpdate } from '@werk/chat'
import type { StartOptions } from '@werk/harness-port'
import { createClaudeCodeHarness } from '@werk/harness-claude-code'
import { type Script, readRecords, type Step } from '@werk/fake-agent'
import type { ChatOptions } from './chat.ts'
import { type Core, startCore } from './core.ts'
import { createMap, mapPaths } from './mapfolder.ts'
import { serve, testPorts, tmpProject, werk } from './testkit.ts'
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

async function open(chat: ChatOptions = {}): Promise<Core> {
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

const send = (core: Core, message: string, extra: { card?: string; conversation?: string; turn?: string; via?: 'next-button' | 'map' } = {}) =>
  call(core.url, 'chat.send', { message, ...extra })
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
  expect(readRecords(scriptPath).find((r) => r.kind === 'message')?.text).toMatch(/^\[the map is now at #what — [^\n]*\]\n[\s\S]*\n\nhello$/)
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
  expect(updates.at(-1)).toEqual({ type: 'chat.turn_end', conversation: 'chat', turn: 'agent-1', ok: true, durationMs: 1500, costUsd: 0.25 })
})

test('the chat log holds the words, the finished block, each tool call and result, and no streamed token', async () => {
  play(richReply())
  const core = await open()
  const watching = watch(core, (u) => u.type === 'chat.turn_end')
  await watching.ready
  await send(core, 'hello', { card: 'what' })
  await watching.finished

  const log = readLog()
  expect(log[0]?.text).toStartWith('[the map is now at #what — ')
  expect(log.map((l) => [l.speaker, l.kind, l.kind === 'tooling' ? '' : l.text])).toEqual([
    ['person', 'tooling', ''],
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
  expect(readLog().map((l) => [l.kind, l.kind === 'tooling' ? '' : l.text, l.session])).toEqual([
    ['tooling', '', ''],
    ['spoken', 'hello', ''],
  ])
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
  expect(messages.map((m) => m.text?.endsWith('\n\nthe waiting message'))).toEqual([true, true])
  await until(
    () => existsSync(join(paths.chat, 'chat.session')) && readFileSync(join(paths.chat, 'chat.session'), 'utf8') === 's9',
    'the new session id',
  )
  // The person's words were written once, under the session of the fresh agent.
  await until(() => existsSync(chatFile()), 'the chat log')
  expect(readLog().map((l) => [l.kind === 'tooling' ? '' : l.text, l.session])).toEqual([
    ['', 's9'],
    ['the waiting message', 's9'],
  ])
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
  await until(() => existsSync(chatFile()) && readLog().length === 3, 'the first reply')
  await send(core, 'second')
  await watching.finished
  expect(launches()).toHaveLength(1)
  await until(() => readLog().length === 6, 'six lines')
  expect(
    readLog()
      .filter((l) => l.kind !== 'tooling')
      .map((l) => l.text),
  ).toEqual(['first', 'one', 'second', 'two'])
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
  const badVia = await call(core.url, 'chat.send', { message: 'x', via: 'mouse' as unknown as 'next-button' }).catch((e) => e)
  expect(badVia.code).toBe('bad-request')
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

const wait = (ms: number): Step => ({ wait: ms })
const text = (id: string, words: string): Step => assistant(id, { type: 'text', text: words })
const messages = () => readRecords(scriptPath).filter((r) => r.kind === 'message')

test('two messages sent while the first reply streams: every part of the first reply belongs to the first turn', async () => {
  play([init('s1'), text('a1', 'part one'), wait(300), text('a2', 'part two'), result()], [text('b1', 'for the second'), result()])
  const core = await open()
  let ends = 0
  const watching = watch(core, (u) => u.type === 'chat.turn_end' && ++ends === 2)
  await watching.ready
  await send(core, 'first', { turn: 'ta' })
  const second = await send(core, 'second', { turn: 'tb' })
  const updates = await watching.finished

  expect(second.turn).toBe('tb')
  const blocks = updates.filter((u) => u.type === 'chat.block').map((u) => [u.turn, u.text])
  expect(blocks).toEqual([
    ['ta', 'part one'],
    ['ta', 'part two'],
    ['tb', 'for the second'],
  ])
  const marks = updates.filter((u) => u.type === 'chat.turn_start' || u.type === 'chat.turn_end').map((u) => `${u.type}:${u.turn}`)
  expect(marks).toEqual(['chat.turn_start:ta', 'chat.turn_end:ta', 'chat.turn_start:tb', 'chat.turn_end:tb'])
  expect(updates.every((u) => 'turn' in u)).toBe(true)
  await until(() => readLog().length === 7, 'the log')
  // The log is in the order of writing, and each line names the turn it belongs to.
  const own = readLog()
    .filter((l) => l.kind !== 'tooling')
    .map((l) => `${l.turn}:${l.text}`)
  expect(own).toEqual(['ta:first', 'tb:second', 'ta:part one', 'ta:part two', 'tb:for the second'])
})

test('a part that arrives with no open turn opens a turn that the server names', async () => {
  play([init('s1'), result()], [text('x1', 'on my own'), result()])
  const core = await open()
  const watching = watch(core, (u) => u.type === 'chat.block')
  await watching.ready
  await send(core, 'hello', { turn: 'ta' })
  // The first reply ended its turn; the next message is then taken by the same agent.
  await until(() => messages().length === 1, 'the first message')
  await Bun.sleep(100)
  // A reply with no message behind it is played by sending a message whose turn the agent has already ended.
  await send(core, 'again', { turn: 'tb' })
  const updates = await watching.finished
  expect(updates.find((u) => u.type === 'chat.block')).toMatchObject({ turn: 'tb' })
})

test('a turn name that is not short and plain, or that an open turn holds, is refused', async () => {
  play([init('s1'), wait(400), result()])
  const core = await open()
  for (const turn of ['a b', '', 'x'.repeat(41), '<i>']) {
    const refused = await send(core, 'x', { turn }).catch((e) => e)
    expect(refused.code).toBe('bad-request')
  }
  expect(launches()).toHaveLength(0)
  await send(core, 'one', { turn: 'same' })
  const twice = await send(core, 'two', { turn: 'same' }).catch((e) => e)
  expect(twice.code).toBe('bad-request')
  const named = await send(core, 'three')
  expect(named.turn).toMatch(/^agent-\d+$/)
})

test('a new agent hears the whole card, the next turn on the same card a reminder, and a new agent after an exit the whole card again', async () => {
  play([init('s1'), result()], [result()], [{ crash: 1 }], [init('s2'), result()])
  const core = await open()
  let ends = 0
  const watching = watch(core, (u) => (u.type === 'chat.turn_end' && ++ends === 3) || u.type === 'chat.dead')
  await watching.ready
  await send(core, 'one', { card: 'what', turn: 't1' })
  await until(() => messages().length === 1, 'message 1')
  await send(core, 'two', { card: 'what', turn: 't2' })
  await until(() => messages().length === 2, 'message 2')
  await Bun.sleep(100)
  await send(core, 'three', { card: 'what', turn: 't3' })
  await watching.finished
  await until(() => launches().length === 1 && messages().length === 3, 'message 3')
  await Bun.sleep(100)
  await send(core, 'four', { card: 'what', turn: 't4' })
  await until(() => messages().length === 4, 'message 4')
  const sent = messages().map((m) => m.text ?? '')
  expect(sent[0]).toMatch(/^\[the map is now at #what — [^\n]*\]\nkind: card\nstatus: decided\n\none$/)
  expect(sent[1]).toMatch(/^\[still on #what — [^\n]*\]\n\ntwo$/)
  expect(sent[2]).toMatch(/^\[still on #what — /)
  expect(launches()).toHaveLength(2)
  expect(sent[3]).toMatch(/^\[the map is now at #what — /)
})

test('a message with no card names the requirements top card, and an id the map does not hold still goes out', async () => {
  play([init('s1'), result()], [result()], [result()])
  const core = await open()
  await send(core, 'home')
  await until(() => messages().length === 1, 'message 1')
  expect(messages()[0]?.text).toMatch(/^\[the map is now at #what — /)
  await send(core, 'lost', { card: 'nope' })
  await until(() => messages().length === 2, 'message 2')
  expect(messages()[1]?.text).toBe('[the map is now at #nope — the map holds no card with this id]\n\nlost')
})

test('an exit before any output with an unknown error is retried once on the same session', async () => {
  play([{ stderr: 'boom' }, { crash: 1 }], [init('s1'), result()])
  const paths = mapPaths(dir)
  const { mkdirSync } = await import('node:fs')
  mkdirSync(paths.chat, { recursive: true })
  writeFileSync(join(paths.chat, 'chat.session'), 'keep')
  const core = await open()
  const watching = watch(core, (u) => u.type === 'chat.turn_end')
  await watching.ready
  await send(core, 'hello', { turn: 't1' })
  const updates = await watching.finished
  expect(launches()).toHaveLength(2)
  expect(launches()[0]?.args?.join(' ')).toContain('--resume keep')
  expect(launches()[1]?.args?.join(' ')).toContain('--resume keep')
  // The retry carries the same message.
  expect(messages()).toHaveLength(2)
  expect(messages()[1]?.text).toBe(messages()[0]?.text)
  expect(updates.some((u) => u.type === 'chat.dead')).toBe(false)
  expect(updates.at(-1)).toMatchObject({ type: 'chat.turn_end', turn: 't1', ok: true })
  expect((await call(core.url, 'chat.read', {})).dead).toBeNull()
})

test('a second early exit is not retried again, and it marks the conversation dead', async () => {
  play([{ stderr: 'boom' }, { crash: 1 }], [{ stderr: 'boom again' }, { crash: 1 }])
  const core = await open()
  const watching = watch(core, (u) => u.type === 'chat.dead')
  await watching.ready
  await send(core, 'hello', { turn: 't1' })
  const updates = await watching.finished
  await Bun.sleep(200)
  expect(launches()).toHaveLength(2)
  expect(updates.at(-1)).toMatchObject({ type: 'chat.dead' })
  expect((updates.at(-1) as { error: string }).error).toContain('boom again')
})

test('an exit with a login error is not retried, ends the turn and marks the conversation dead', async () => {
  play([{ stderr: 'Not logged in. Please run /login' }, { crash: 1 }], [init('s1'), result()])
  const core = await open()
  const watching = watch(core, (u) => u.type === 'chat.dead')
  await watching.ready
  await send(core, 'hello', { turn: 't1' })
  const updates = await watching.finished
  await Bun.sleep(200)
  expect(launches()).toHaveLength(1)
  const end = updates.find((u) => u.type === 'chat.turn_end')
  expect(end).toMatchObject({ turn: 't1', ok: false })
  expect((end as { error: string }).error).toContain('before the reply ended')
  expect((await call(core.url, 'chat.read', {})).dead?.error).toContain('Not logged in')
})

test('an exit after a reply part is not retried, ends every open turn, and a new message starts a new agent that clears the dead state', async () => {
  play([init('s1'), text('a1', 'half'), wait(300), { crash: 3 }], [init('s2'), result()])
  const core = await open()
  const watching = watch(core, (u) => u.type === 'chat.dead')
  await watching.ready
  await send(core, 'first', { turn: 'ta' })
  await send(core, 'second', { turn: 'tb' })
  const updates = await watching.finished
  await Bun.sleep(200)
  expect(launches()).toHaveLength(1)
  const ends = updates.filter((u) => u.type === 'chat.turn_end')
  expect(ends.map((u) => u.turn)).toEqual(['ta', 'tb'])
  expect((ends[0] as { error: string }).error).toContain('the agent exited before the reply ended')
  expect((ends[1] as { error: string }).error).toBe('the agent exited before this message got an answer')
  const read = await call(core.url, 'chat.read', {})
  expect(read.dead?.error).toContain('code 3')
  expect(read.turns).toEqual([])
  // The waiting message is not kept for the next agent.
  expect(readFileSync(join(mapPaths(dir).chat, 'chat.session'), 'utf8')).toBe('s1')

  const after = watch(core, (u) => u.type === 'chat.turn_end')
  await after.ready
  await send(core, 'third', { turn: 'tc' })
  await after.finished
  expect(launches()).toHaveLength(2)
  expect(
    messages()
      .filter((m) => m.launch === 2)
      .map((m) => m.text?.endsWith('third')),
  ).toEqual([true])
  expect((await call(core.url, 'chat.read', {})).dead).toBeNull()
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
  await until(() => answers().length === 1, 'the answer')
  // The fake agent records the answer when it reads its input, a moment after the call returns.
  await until(() => answers().length === 1, 'the answer to reach the agent')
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

/** A decided build rule under `how`, made through the command line of the running core. */
async function decidedRule(id: string, title: string) {
  for (const args of [
    ['add', id, '--title', title, '--why', 'A reason.', '--parent', 'how', '--who', 'me'],
    ['kill', id, '--form', 'revisit'],
    ['status', id, 'decided'],
    ['accept', id, '--actor', 'you'],
  ]) {
    const result = await werk(dir, args)
    expect(`${args.join(' ')} => ${result.code}`).toEndWith('=> 0')
  }
}

test('the chat agent starts with the instructions after its system prompt, the titles of decided how cards and the subagent', async () => {
  play([init('s1'), result()])
  const core = await open()
  await decidedRule('rule-b', 'Rule b is decided')
  await werk(dir, ['add', 'rule-d', '--title', 'Rule d is open', '--why', 'A reason.', '--parent', 'how'])
  await send(core, 'hello', { card: 'what' })
  await until(() => launches().length === 1, 'the launch')

  const args = launches()[0]?.args as string[]
  const text = args[args.indexOf('--append-system-prompt') + 1] as string
  expect(text.startsWith('# werk: working with the decision map')).toBe(true)
  expect(text).not.toMatch(/prototype|werk plan/i)
  expect(text.indexOf('# werk: working')).toBeLessThan(text.indexOf('- #rule-b — Rule b is decided'))
  expect(text).not.toContain('#rule-d')
  expect(JSON.parse(args[args.indexOf('--agents') + 1] as string)).toHaveProperty('test-scope')
})

test('the agent is started with the launcher first on its search list, and werk there runs the server checkout', async () => {
  const started: StartOptions[] = []
  const harness = createClaudeCodeHarness()
  const core = await open({
    harness: { ...harness, start: (options, runner) => (started.push(options), harness.start(options, runner)) },
  })
  play([init('s1'), result()])
  await send(core, 'hello')
  await until(() => started.length === 1, 'the start')
  const folder = (started[0]?.env?.PATH ?? '').split(':')[0] as string
  expect(folder).toBe(join(mapPaths(dir).folder, 'launcher'))
  const launcher = Bun.spawnSync([join(folder, 'werk'), 'help'], { cwd: dir })
  expect(launcher.stdout.toString()).toContain('werk verbs')
  expect(readFileSync(join(folder, 'werk'), 'utf8')).toContain(join(import.meta.dir, 'cli.ts'))
})

test('an interrupt stops the turn that runs, which ends with its own end line, and the next message still gets a reply', async () => {
  play([init('s1'), text('a1', 'part one'), wait(20_000), text('a2', 'never'), result()], [text('b1', 'after the stop'), result()])
  const core = await open()
  let ends = 0
  const watching = watch(core, (u) => u.type === 'chat.turn_end' && ++ends === 2)
  await watching.ready
  await send(core, 'first', { turn: 'ta' })
  await until(() => watching.updates.some((u) => u.type === 'chat.block'), 'the first part')
  expect(await call(core.url, 'chat.interrupt', {})).toEqual({ conversation: 'chat', stopped: true })
  await send(core, 'second', { turn: 'tb' })
  const updates = await watching.finished

  const ended = updates.filter((u) => u.type === 'chat.turn_end')
  expect(ended.map((u) => [u.turn, u.ok])).toEqual([
    ['ta', false],
    ['tb', true],
  ])
  expect(updates.filter((u) => u.type === 'chat.block').map((u) => u.text)).toEqual(['part one', 'after the stop'])
})

test('an interrupt with no turn running, or no agent, stops nothing', async () => {
  play([init('s1'), text('a1', 'done'), result()])
  const core = await open()
  expect(await call(core.url, 'chat.interrupt', {})).toEqual({ conversation: 'chat', stopped: false })
  const watching = watch(core, (u) => u.type === 'chat.turn_end')
  await watching.ready
  await send(core, 'hello')
  await watching.finished
  expect(await call(core.url, 'chat.interrupt', {})).toEqual({ conversation: 'chat', stopped: false })
  await expect(call(core.url, 'chat.interrupt', { conversation: '../x' })).rejects.toBeInstanceOf(WireError)
})

const tasksEvent = (tasks: unknown[]): Step => ({ event: { type: 'system', subtype: 'background_tasks', tasks } })

test('the count of background tasks is the length of the last list, no other event changes it, and an exit sets it to zero', async () => {
  play([init('s1'), tasksEvent([{ id: 'a' }, { id: 'b' }]), text('a1', 'working'), result(), wait(200), tasksEvent([]), result()])
  const core = await open()
  const watching = watch(core, (u) => u.type === 'chat.background' && u.count === 0)
  await watching.ready
  await send(core, 'go', { turn: 'ta' })
  const updates = await watching.finished
  expect(updates.filter((u) => u.type === 'chat.background').map((u) => (u as { count: number }).count)).toEqual([2, 0])
  expect((await call(core.url, 'chat.read', {})).background).toBe(0)
})

test('an exit of the agent sets the background count to zero', async () => {
  play([init('s1'), tasksEvent([{ id: 'a' }, { id: 'b' }]), text('a1', 'half'), wait(100), { crash: 3 }])
  const core = await open()
  const watching = watch(core, (u) => u.type === 'chat.dead')
  await watching.ready
  await send(core, 'go', { turn: 'ta' })
  const updates = await watching.finished
  expect(updates.filter((u) => u.type === 'chat.background').map((u) => (u as { count: number }).count)).toEqual([2, 0])
  expect((await call(core.url, 'chat.read', {})).background).toBe(0)
})

test('a message sent by a next button says so in the chat log', async () => {
  play(richReply())
  const core = await open()
  const watching = watch(core, (u) => u.type === 'chat.turn_end')
  await watching.ready
  await send(core, 'merge it', { card: 'what', via: 'next-button' })
  await watching.finished
  const tooling = readLog().filter((l) => l.speaker === 'person' && l.kind === 'tooling')
  expect(tooling.some((l) => l.text?.includes('next button'))).toBe(true)
})

const OPUS = 'claude-opus-5-5'
const SONNET = 'claude-sonnet-5-5[1m]'
const argAfter = (args: string[] | undefined, flag: string) => args?.[(args?.indexOf(flag) ?? -2) + 1]
type ReadResult = Awaited<ReturnType<typeof readChatOf>>
const readChatOf = (core: Core) => call(core.url, 'chat.read', {})
const sendAndWait = async (core: Core, message: string, turn: string) => {
  const watching = watch(core, (u) => u.type === 'chat.turn_end' && u.turn === turn)
  await watching.ready
  await send(core, message, { turn })
  return watching.finished
}

test('a new conversation reads as Sonnet with the Opus advisor at high with an empty pie, and the agent starts on it', async () => {
  play([init('s1'), text('a1', 'hi'), result()])
  const core = await open()
  const read: ReadResult = await readChatOf(core)
  expect(read.settings).toEqual({ model: SONNET, advisor: OPUS, effort: 'high', fill: 0, window: 1_000_000, clearFrom: 0 })
  await sendAndWait(core, 'hello', 'ta')
  const [launch] = launches()
  expect(argAfter(launch?.args, '--model')).toBe(SONNET)
  expect(argAfter(launch?.args, '--effort')).toBe('high')
  expect(argAfter(launch?.args, '--settings')).toBe(JSON.stringify({ advisorModel: OPUS }))
})

test('a switch to Opus restarts the agent on the same session with the Opus id and medium effort, and every page learns of it', async () => {
  play([init('s1'), text('a1', 'hi'), result()])
  const core = await open()
  await sendAndWait(core, 'hello', 'ta')
  const watching = watch(core, (u) => u.type === 'chat.settings')
  await watching.ready
  const switched = await call(core.url, 'chat.model', { model: OPUS, advisor: null })
  expect(switched.settings).toMatchObject({ model: OPUS, advisor: null, effort: 'medium', window: 200_000 })
  await until(() => launches().length === 2, 'the second launch')
  const second = launches()[1]
  expect(argAfter(second?.args, '--model')).toBe(OPUS)
  expect(argAfter(second?.args, '--effort')).toBe('medium')
  expect(second?.args).not.toContain('--settings')
  expect(argAfter(second?.args, '--resume')).toBe('s1')
  // The stop was on purpose: the conversation is not dead, and no message was sent to the new agent.
  expect((await readChatOf(core)).dead).toBeNull()
  expect(messages()).toHaveLength(1)
  expect((await watching.finished).at(-1)).toMatchObject({ type: 'chat.settings', settings: { model: OPUS } })
})

test('an effort change restarts the agent on the same session at the new effort, and a switch back resets it to the start value', async () => {
  play([init('s1'), text('a1', 'hi'), result()])
  const core = await open()
  await sendAndWait(core, 'hello', 'ta')
  await call(core.url, 'chat.effort', { effort: 'max' })
  await until(() => launches().length === 2, 'the second launch')
  expect(argAfter(launches()[1]?.args, '--effort')).toBe('max')
  expect(argAfter(launches()[1]?.args, '--resume')).toBe('s1')
  await call(core.url, 'chat.model', { model: OPUS, advisor: null })
  expect((await readChatOf(core)).settings.effort).toBe('medium')
})

test('the server refuses any other pair of model and advisor, and any other effort', async () => {
  const core = await open()
  for (const body of [
    { model: 'sonnet', advisor: 'opus' },
    { model: SONNET, advisor: null },
    { model: OPUS, advisor: OPUS },
    { model: 'claude-haiku-5-5', advisor: null },
  ])
    await expect(call(core.url, 'chat.model', body)).rejects.toMatchObject({ code: 'bad-request' })
  await expect(call(core.url, 'chat.effort', { effort: 'extra high' })).rejects.toMatchObject({ code: 'bad-request' })
  expect((await readChatOf(core)).settings.model).toBe(SONNET)
})

test('a switch, an effort change and a clear are refused while a turn is open, and nothing changes', async () => {
  play([init('s1'), text('a1', 'part one'), wait(600), text('a2', 'part two'), result()])
  const core = await open()
  const watching = watch(core, (u) => u.type === 'chat.turn_end')
  await watching.ready
  await send(core, 'first', { turn: 'ta' })
  await until(() => watching.updates.some((u) => u.type === 'chat.block'), 'the first part')
  await expect(call(core.url, 'chat.model', { model: OPUS, advisor: null })).rejects.toMatchObject({ code: 'busy' })
  await expect(call(core.url, 'chat.effort', { effort: 'low' })).rejects.toMatchObject({ code: 'busy' })
  await expect(call(core.url, 'chat.clear', {})).rejects.toMatchObject({ code: 'busy' })
  expect((await readChatOf(core)).settings).toMatchObject({ model: SONNET, effort: 'high', clearFrom: 0 })
  await watching.finished
  expect(launches()).toHaveLength(1)
  expect((await readChatOf(core)).messages.length).toBeGreaterThan(0)
})

const usageOf = (counts: Record<string, number>): Step => ({
  event: { type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'hi' }], usage: counts } },
})
const finished = (modelUsage: unknown): Step => ({
  event: { type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.1, duration_ms: 10, modelUsage },
})

test('the fill is the latest call usage over the window that the result reports for the conversation own model, and it is published', async () => {
  play([
    init('s1'),
    usageOf({ input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 1000 }),
    usageOf({ input_tokens: 20, output_tokens: 30, cache_read_input_tokens: 200, cache_creation_input_tokens: 2000 }),
    finished({ [SONNET]: { contextWindow: 900_000 }, [OPUS]: { contextWindow: 200_000 } }),
  ])
  const core = await open()
  const updates = await sendAndWait(core, 'hello', 'ta')
  expect(updates.filter((u) => u.type === 'chat.settings').map((u) => (u as { settings: { fill: number } }).settings.fill)).toEqual([
    1115, 2250, 2250,
  ])
  expect((await readChatOf(core)).settings).toMatchObject({ fill: 2250, window: 900_000 })
})

test('the settings survive a server restart and come back with the read before any message', async () => {
  play([init('s1'), usageOf({ input_tokens: 4000 }), finished({ [OPUS]: { contextWindow: 200_000 } })])
  const first = await open()
  await sendAndWait(first, 'hello', 'ta')
  await call(first.url, 'chat.model', { model: OPUS, advisor: null })
  await call(first.url, 'chat.effort', { effort: 'low' })
  await first.stop()

  const second = await open()
  const read = await readChatOf(second)
  expect(read.settings).toEqual({ model: OPUS, advisor: null, effort: 'low', fill: 4000, window: 200_000, clearFrom: 0 })
})

test('a broken settings file means the default model and an empty pie', async () => {
  mkdirSync(mapPaths(dir).chat, { recursive: true })
  writeFileSync(join(mapPaths(dir).chat, 'chat.settings.json'), '{ not json')
  const core = await open()
  expect((await readChatOf(core)).settings).toEqual({ model: SONNET, advisor: OPUS, effort: 'high', fill: 0, window: 1_000_000, clearFrom: 0 })
})

test('a clear drops the stored session, keeps every line of the chat log, and every read returns only the lines after it', async () => {
  play(
    [init('s1'), usageOf({ input_tokens: 4000 }), finished({ [SONNET]: { contextWindow: 1_000_000 } })],
    [init('s2'), text('b1', 'fresh start'), result()],
  )
  const core = await open()
  await sendAndWait(core, 'hello', 'ta')
  const before = readLog().length
  expect(before).toBeGreaterThan(1)
  const watching = watch(core, (u) => u.type === 'chat.cleared')
  await watching.ready
  const cleared = await call(core.url, 'chat.clear', {})
  expect(cleared.settings).toMatchObject({ model: SONNET, fill: 0, clearFrom: before })
  expect((await watching.finished).map((u) => u.type)).toContain('chat.cleared')
  expect(existsSync(join(mapPaths(dir).chat, 'chat.session'))).toBe(false)
  expect(readLog()).toHaveLength(before)
  expect((await readChatOf(core)).messages).toEqual([])

  // The next message starts an empty context, and the shown chat holds only what follows the clear.
  await sendAndWait(core, 'again', 'tb')
  expect(launches().at(-1)?.args).not.toContain('--resume')
  const shown = (await readChatOf(core)).messages
  expect(shown.map((m) => m.text)).toContain('again')
  expect(shown.map((m) => m.text)).not.toContain('hello')
  expect(readLog().map((m) => m.text)).toContain('hello')

  // A reload, a restart and a second page all read the same.
  await core.stop()
  const reopened = await open()
  expect((await readChatOf(reopened)).messages).toEqual(shown)
  expect((await readChatOf(reopened)).settings.clearFrom).toBe(before)
})

test('a clear with no live agent saves the position and starts no agent', async () => {
  play([init('s1'), text('a1', 'hi'), result()])
  const core = await open()
  await sendAndWait(core, 'hello', 'ta')
  await core.stop()
  const reopened = await open()
  const lines = readLog().length
  await call(reopened.url, 'chat.clear', {})
  expect((await readChatOf(reopened)).settings.clearFrom).toBe(lines)
  expect(launches()).toHaveLength(1)
})

test('a quote still finds words that came before a clear', async () => {
  play([init('s1'), text('a1', 'the old words'), result()])
  const core = await open()
  await sendAndWait(core, 'hello', 'ta')
  await call(core.url, 'chat.clear', {})
  expect((await readChatOf(core)).messages).toEqual([])
  const found = await call(core.url, 'chat.recall', { reference: 'chat' })
  expect(found.messages.map((m) => m.text)).toContain('the old words')
})

test('a message that the map sent says so in the chat log', async () => {
  play(richReply())
  const core = await open()
  const watching = watch(core, (u) => u.type === 'chat.turn_end')
  await watching.ready
  await send(core, 'accepted #x', { card: 'what', via: 'map' })
  await watching.finished
  const tooling = readLog().filter((l) => l.speaker === 'person' && l.kind === 'tooling')
  expect(tooling.some((l) => l.text === '[sent by the map]')).toBe(true)
})

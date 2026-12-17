import { expect, test } from 'bun:test'
import type { ChatLine, ChatUpdate } from '@werk/wire'
import {
  callInProgress,
  emptyThread,
  offeredReplies,
  reduceThread,
  runningTurn,
  type Thread,
  type ThreadAction,
  type ThreadTurn,
  turnOpen,
  turnSeconds,
  waitsForReply,
} from './chat-thread.ts'

const turnAt = (thread: Thread, index: number) => thread.turns[index] as ThreadTurn
const run = (actions: ThreadAction[], from: Thread = emptyThread()) => actions.reduce(reduceThread, from)
const up = (update: Record<string, unknown>, now = 1000, replay?: boolean): ThreadAction => ({
  type: 'update',
  update: { conversation: 'chat', ...update } as ChatUpdate,
  now,
  ...(replay ? { replay } : {}),
})
const start = (turn: string, now = 1000) => up({ type: 'chat.turn_start', turn }, now)
const block = (turn: string, id: string, kind: string, text: string, now = 1000, replay?: boolean) =>
  up({ type: 'chat.block', turn, id, kind, text }, now, replay)
const token = (turn: string, id: string, text: string) => up({ type: 'chat.token', turn, id, text })
const end = (turn: string, extra: Record<string, unknown> = {}) =>
  up({ type: 'chat.turn_end', turn, ok: true, durationMs: 12_000, costUsd: 0.04, ...extra })
const line = (extra: Partial<ChatLine>): ChatLine => ({ speaker: 'agent', at: '', session: 's', kind: 'spoken', text: '', ...extra })

test('a thread starts empty and not loaded, and a read marks it loaded', () => {
  expect(emptyThread()).toEqual({ loaded: false, turns: [] })
  expect(run([{ type: 'loaded', messages: [], open: [], now: 0 }])).toEqual({ loaded: true, turns: [] })
})

test('a sent message shows at once, and a refused one leaves the thread', () => {
  const sent = run([{ type: 'sent', turn: 'ta', text: 'hello' }])
  expect(sent.turns[0]).toMatchObject({ turn: 'ta', message: 'hello', sending: true, started: false })
  expect(run([{ type: 'accepted', turn: 'ta' }], sent).turns[0]?.sending).toBe(false)
  expect(run([{ type: 'refused', turn: 'ta' }], sent).turns).toEqual([])
})

test('tokens stream into a block, and the finished block replaces it under the same id', () => {
  const streaming = run([{ type: 'sent', turn: 'ta', text: 'q' }, start('ta'), token('ta', 'm1:0', 'hel'), token('ta', 'm1:0', 'lo\n```ts\nlet x')])
  expect(streaming.turns[0]?.blocks).toEqual([{ type: 'text', id: 'm1:0', text: 'hello\n```ts\nlet x', done: false, stored: false }])
  const done = run([block('ta', 'm1:0', 'spoken', 'hello\n\n```ts\nlet x = 1\n```')], streaming)
  expect(done.turns[0]?.blocks).toEqual([{ type: 'text', id: 'm1:0', text: 'hello\n\n```ts\nlet x = 1\n```', done: true, stored: false }])
  // A late token never changes a finished block.
  expect(run([token('ta', 'm1:0', 'late')], done).turns[0]?.blocks[0]).toMatchObject({ text: 'hello\n\n```ts\nlet x = 1\n```', done: true })
})

test('consecutive tool calls make one run, and a text block starts the next one', () => {
  const thread = run([
    start('ta'),
    block('ta', 't1', 'tool_call', 'Read {"file_path":"a.ts"}'),
    block('ta', 't2', 'tool_call', 'Bash {"command":"ls"}'),
    block('ta', 't3', 'tool_call', 'Task {}'),
    block('ta', 'm2:0', 'spoken', 'done'),
    block('ta', 't4', 'tool_call', 'Glob {"pattern":"*"}'),
  ])
  const blocks = thread.turns[0]?.blocks ?? []
  expect(blocks.map((b) => (b.type === 'tools' ? b.calls.map((c) => c.name) : b.type))).toEqual([['Read', 'Bash', 'Task'], 'text', ['Glob']])
})

test('a result fills the call that it names, and the call in progress is the latest call with no result', () => {
  const running = run([start('ta', 1000), block('ta', 't1', 'tool_call', 'Bash {"command":"werk stale"}', 2000)])
  const turn = turnAt(running, 0)
  expect(callInProgress(turn)).toMatchObject({ id: 't1', startedAt: 2000 })
  const finished = turnAt(run([block('ta', 't1:result', 'tool_result', 'ok', 5000)], running), 0)
  expect(callInProgress(finished)).toBeUndefined()
  const first = finished.blocks[0]
  expect(first?.type === 'tools' && first.calls[0]).toMatchObject({ output: 'ok', startedAt: 2000, endedAt: 5000 })
  // A result that names no call is left out.
  expect(run([block('ta', 'zz:result', 'tool_result', 'x')], running).turns[0]?.blocks).toEqual(running.turns[0]?.blocks)
  // A turn that ended has no call in progress.
  expect(callInProgress(turnAt(run([end('ta')], running), 0))).toBeUndefined()
  expect(callInProgress(turnAt(run([start('tb'), block('tb', 'x', 'spoken', 'hi')]), 0))).toBeUndefined()
})

test('the status anchors the seconds of the turn, and the end keeps its duration, cost and error', () => {
  const thread = run([start('ta', 1000), up({ type: 'chat.status', turn: 'ta', state: 'running a tool', seconds: 4, tokens: 120 }, 10_000)])
  expect(thread.turns[0]?.status).toEqual({ state: 'running a tool', startedAt: 6000, tokens: 120 })
  expect(turnSeconds(turnAt(thread, 0), 13_500)).toBe(7)
  expect(turnSeconds(turnAt(run([start('tb')]), 0), 0)).toBe(0)
  const ended = run([end('ta', { ok: false, error: 'no login' })], thread)
  expect(ended.turns[0]?.end).toEqual({ ok: false, durationMs: 12_000, costUsd: 0.04, error: 'no login' })
  expect(runningTurn(thread)?.turn).toBe('ta')
  expect(runningTurn(ended)).toBeUndefined()
})

test('a part with no known turn opens a turn with no message, and an update of another kind changes nothing', () => {
  const thread = run([block('agent-1', 'm1:0', 'spoken', 'on my own')])
  expect(thread.turns[0]).toMatchObject({ turn: 'agent-1', message: null, started: true })
  expect(run([up({ type: 'chat.dead', error: 'x' })], thread)).toBe(thread)
  expect(run([block('agent-1', 'x', 'tooling', 'card')], thread)).toBe(thread)
})

test('a second message waits for the reply above until its turn starts, and the first reply lands above it', () => {
  const thread = run([
    { type: 'sent', turn: 'ta', text: 'first' },
    start('ta'),
    block('ta', 'a1', 'spoken', 'part one'),
    { type: 'sent', turn: 'tb', text: 'second' },
  ])
  const [a, b] = thread.turns as [(typeof thread.turns)[0], (typeof thread.turns)[0]]
  expect(waitsForReply(thread, a)).toBe(false)
  expect(waitsForReply(thread, b)).toBe(true)
  const later = run([block('ta', 'a2', 'spoken', 'part two')], thread)
  expect(later.turns[0]?.blocks.map((x) => x.type === 'text' && x.text)).toEqual(['part one', 'part two'])
  expect(later.turns[1]?.blocks).toEqual([])
  const next = run([end('ta'), start('tb')], later)
  expect(waitsForReply(next, turnAt(next, 1))).toBe(false)
})

test('a read of the stored log groups lines by turn name, even when a late part follows the next message', () => {
  const messages = [
    line({ speaker: 'person', kind: 'tooling', text: '[the map is now at #what]', turn: 'ta' }),
    line({ speaker: 'person', text: 'first', turn: 'ta' }),
    line({ speaker: 'person', text: 'second', turn: 'tb' }),
    line({ text: 'part one', turn: 'ta' }),
    line({ kind: 'tool_call', text: 'Bash {"command":"ls"}', turn: 'ta' }),
    line({ kind: 'tool_result', text: 'a.txt', turn: 'ta' }),
    line({ text: 'for the second', turn: 'tb' }),
  ]
  const thread = run([{ type: 'loaded', messages, open: [{ turn: 'tb', started: true }], now: 0 }])
  expect(thread.turns.map((t) => [t.turn, t.message])).toEqual([
    ['ta', 'first'],
    ['tb', 'second'],
  ])
  expect(thread.turns[0]?.end).toEqual({ ok: true, durationMs: null, costUsd: null })
  expect(thread.turns[1]?.end).toBeNull()
  const run0 = thread.turns[0]?.blocks[1]
  expect(run0?.type === 'tools' && run0.calls[0]).toMatchObject({ name: 'Bash', output: 'a.txt' })
})

test('lines with no turn name group by message, and a turn that is open with no lines yet is a message that waits', () => {
  const messages = [line({ speaker: 'person', text: 'old' }), line({ text: 'old reply' }), line({ speaker: 'person', text: 'older still' })]
  const thread = run([{ type: 'loaded', messages, open: [{ turn: 'tz', started: false }], now: 0 }])
  expect(thread.turns.map((t) => t.message)).toEqual(['old', 'older still', null])
  expect(thread.turns[2]).toMatchObject({ turn: 'tz', started: false, end: null })
  expect(run([{ type: 'loaded', messages: [line({ text: 'orphan' })], open: [], now: 0 }]).turns[0]?.blocks).toHaveLength(1)
})

test('a read keeps the message that is still sending, and drops the lines that repeat it', () => {
  const sent = run([{ type: 'sent', turn: 'tx', text: 'in flight' }])
  const thread = run(
    [{ type: 'loaded', messages: [line({ speaker: 'person', text: 'in flight', turn: 'tx' })], open: [{ turn: 'tx', started: false }], now: 0 }],
    sent,
  )
  expect(thread.turns).toHaveLength(1)
  expect(thread.turns[0]).toMatchObject({ turn: 'tx', sending: true })
})

test('an update that came in while the conversation loaded does not repeat what the read holds', () => {
  const messages = [
    line({ speaker: 'person', text: 'q', turn: 'ta' }),
    line({ text: 'hello', turn: 'ta' }),
    line({ kind: 'tool_call', text: 'Bash {"command":"ls"}', turn: 'ta' }),
  ]
  const loaded = run([{ type: 'loaded', messages, open: [{ turn: 'ta', started: true }], now: 0 }])
  const replayed = run(
    [
      block('ta', 'm1:0', 'spoken', 'hello', 1000, true),
      block('ta', 't1', 'tool_call', 'Bash {"command":"ls"}', 1000, true),
      block('ta', 't1:result', 'tool_result', 'a.txt', 1000, true),
      block('ta', 'm2:0', 'spoken', 'new', 1000, true),
    ],
    loaded,
  )
  const blocks = replayed.turns[0]?.blocks ?? []
  expect(blocks.map((b) => (b.type === 'text' ? b.text : b.calls.map((c) => `${c.name}:${c.output}`).join()))).toEqual(['hello', 'Bash:a.txt', 'new'])
})

test('a stored message shows the images that its tooling lines map to tokens, and the tooling lines start no turn by themselves', () => {
  const person = (extra: Partial<ChatLine>) => line({ speaker: 'person', ...extra })
  const thread = run([
    {
      type: 'loaded',
      now: 0,
      open: [],
      messages: [
        person({ kind: 'tooling', text: '[the map is now at #what — x]', turn: 't1' }),
        person({
          kind: 'tooling',
          text: '[Image #1] is the image at /p/.werk/attachments/a-1.png\nOpen each image with your Read tool before you answer.',
          turn: 't1',
        }),
        person({ text: 'look [Image #1]', turn: 't1' }),
        line({ text: 'ok', turn: 't1' }),
        person({ kind: 'tooling', text: '[the map is now at #what — x]' }),
        person({ text: 'old message' }),
      ],
    },
  ])
  expect(thread.turns).toHaveLength(2)
  expect(turnAt(thread, 0)).toMatchObject({ turn: 't1', message: 'look [Image #1]', images: [{ token: '[Image #1]', name: 'a-1.png' }] })
  expect(turnAt(thread, 1)).toMatchObject({ message: 'old message', images: [] })
})

test('a sent message carries its images', () => {
  const sent = run([{ type: 'sent', turn: 'ta', text: 'x [Image #1]', images: [{ token: '[Image #1]', name: 'a.png' }] }])
  expect(turnAt(sent, 0).images).toEqual([{ token: '[Image #1]', name: 'a.png' }])
})

test('the newest finished turn offers the replies of its last message, and a later message or a failed turn offers none', () => {
  const end = (turn: string, ok = true) => up({ type: 'chat.turn_end', turn, ok, durationMs: 1, costUsd: null })
  const done = run([{ type: 'sent', turn: 'a', text: 'hi' }, block('a', 'a:0', 'spoken', 'Next: say "go" or "stop"'), end('a')])
  expect(offeredReplies(done, turnAt(done, 0))).toEqual(['go', 'stop'])
  const running = run([{ type: 'sent', turn: 'a', text: 'hi' }, block('a', 'a:0', 'spoken', 'Next: say "go"')])
  expect(offeredReplies(running, turnAt(running, 0))).toEqual([])
  const failed = run([{ type: 'sent', turn: 'a', text: 'hi' }, block('a', 'a:0', 'spoken', 'Next: say "go"'), end('a', false)])
  expect(offeredReplies(failed, turnAt(failed, 0))).toEqual([])
  const later = run([{ type: 'sent', turn: 'b', text: 'go' }], done)
  expect(offeredReplies(later, turnAt(later, 0))).toEqual([])
  const toolsOnly = run([{ type: 'sent', turn: 'a', text: 'hi' }, block('a', 't', 'tool_call', 'Read {}'), end('a')])
  expect(offeredReplies(toolsOnly, turnAt(toolsOnly, 0))).toEqual([])
})

test('a clear empties the thread of every page, and a turn that waits or runs keeps the thread open for the switch guard', () => {
  const up = (update: Record<string, unknown>): ThreadAction => ({
    type: 'update',
    update: { conversation: 'chat', ...update } as ChatUpdate,
    now: 1000,
  })
  let thread: Thread = emptyThread()
  thread = reduceThread(thread, {
    type: 'loaded',
    messages: [{ speaker: 'person', at: 'x', session: 's', kind: 'spoken', text: 'hi', turn: 'ta' }],
    open: [],
    now: 1,
  })
  expect(thread.turns).toHaveLength(1)
  expect(turnOpen(thread)).toBe(false)
  const cleared = reduceThread(thread, up({ type: 'chat.cleared' }))
  expect(cleared).toEqual({ loaded: true, turns: [] })
  const sent = reduceThread(cleared, { type: 'sent', turn: 'tb', text: 'again' })
  expect(turnOpen(sent)).toBe(true)
  expect(turnOpen(reduceThread(sent, up({ type: 'chat.turn_end', turn: 'tb', ok: true, durationMs: 1, costUsd: 0 })))).toBe(false)
  expect(turnOpen(reduceThread(sent, { type: 'refused', turn: 'tb' }))).toBe(false)
})

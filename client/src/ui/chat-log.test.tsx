import { expect, test } from 'bun:test'
import { reduceThread, type Thread, type ThreadAction } from '@werk/headless'
import type { ChatUpdate } from '@werk/wire'
import { renderToStaticMarkup } from 'react-dom/server'
import { ChatLog, endLine, STARTERS } from './chat-log.tsx'

const up = (update: Record<string, unknown>, now = 1000): ThreadAction => ({
  type: 'update',
  update: { conversation: 'chat', ...update } as ChatUpdate,
  now,
})
const thread = (...actions: ThreadAction[]): Thread => actions.reduce(reduceThread, { loaded: true, turns: [] } as Thread)
const draw = (t: Thread, extra: { now?: number; failed?: string | null } = {}) =>
  renderToStaticMarkup(
    <ChatLog
      thread={t}
      ids={new Set(['checkout-retry'])}
      now={extra.now ?? 0}
      failed={extra.failed ?? null}
      onRetry={() => {}}
      onStarter={() => {}}
      onReply={() => {}}
    />,
  )
const call = (turn: string, id: string, text: string, now = 1000) => up({ type: 'chat.block', turn, id, kind: 'tool_call', text }, now)

test('a conversation that is being read shows placeholders in the shape of a message and a reply', () => {
  const html = draw({ loaded: false, turns: [] })
  expect(html).toContain('data-state="loading"')
  expect(html).toContain('aria-busy="true"')
  expect(html).toContain('animate-pulse')
})

test('a conversation with no message shows a heading and the starter buttons', () => {
  const html = draw(thread())
  expect(html).toContain('data-state="empty"')
  for (const starter of STARTERS) expect(html).toContain(`>${starter}</button>`)
  expect(STARTERS).toContain('Explain this card')
})

test('a conversation that could not be read says why and offers a retry', () => {
  const html = draw({ loaded: false, turns: [] }, { failed: 'server not reachable' })
  expect(html).toContain('role="alert"')
  expect(html).toContain('server not reachable')
  expect(html).toContain('Try again')
  // A failure after the thread was drawn leaves the thread on screen.
  expect(draw(thread({ type: 'sent', turn: 'ta', text: 'hello' }), { failed: 'x' })).toContain('data-turn="ta"')
})

test('a message and its reply render with the shared renderer, and a card reference links when the map can open it', () => {
  const html = draw(thread({ type: 'sent', turn: 'ta', text: 'see #checkout-retry and #gone' }))
  expect(html).toContain('data-role="message"')
  expect(html).toContain('href="/map/checkout-retry"')
  expect(html).not.toContain('href="/map/gone"')
})

test('a reply that streams renders an unclosed code fence, and the finished block replaces it', () => {
  const streaming = thread(up({ type: 'chat.token', turn: 'ta', id: 'm1:0', text: 'look:\n```ts\nlet x = 1' }))
  expect(draw(streaming)).toContain('data-part="streaming"')
  expect(draw(streaming)).toContain('<pre')
  const done = reduceThread(streaming, up({ type: 'chat.block', turn: 'ta', id: 'm1:0', kind: 'spoken', text: 'look:\n\n```ts\nlet x = 1\n```' }))
  const html = draw(done)
  expect(html).toContain('data-part="text"')
  expect(html).not.toContain('data-part="streaming"')
  expect(html.match(/<pre/g)).toHaveLength(1)
})

test('a second message shows the waiting mark while the reply above runs, and the mark goes when its turn starts', () => {
  const two = thread({ type: 'sent', turn: 'ta', text: 'first' }, up({ type: 'chat.turn_start', turn: 'ta' }), {
    type: 'sent',
    turn: 'tb',
    text: 'second',
  })
  expect(draw(two)).toContain('waits for the reply above')
  expect(draw(two).match(/data-waiting/g)).toHaveLength(1)
  const started = reduceThread(
    reduceThread(two, up({ type: 'chat.turn_end', turn: 'ta', ok: true, durationMs: 1000, costUsd: 0 })),
    up({ type: 'chat.turn_start', turn: 'tb' }),
  )
  expect(draw(started)).not.toContain('waits for the reply above')
})

test('three tool calls collapse into one closed line that names the latest call and counts three', () => {
  const html = draw(
    thread(
      up({ type: 'chat.turn_start', turn: 'ta' }),
      call('ta', 't1', 'Read {"file_path":"src/a.ts"}'),
      call('ta', 't2', 'Glob {"pattern":"*.ts"}'),
      call('ta', 't3', 'Bash {"command":"werk show retry"}'),
    ),
  )
  expect(html.match(/<details/g)).toHaveLength(1)
  expect(html).not.toContain('<details open')
  expect(html).toContain('Bash werk show retry')
  expect(html).toContain('· 3 calls')
  // Opened, the run lists every call with its input.
  expect(html.match(/data-call=""/g)).toHaveLength(3)
  expect(html).toContain('src/a.ts')
})

test('the call in progress shows a timer that counts up, and a finished call shows its time when the run is opened', () => {
  const running = thread(up({ type: 'chat.turn_start', turn: 'ta' }, 1000), call('ta', 't1', 'Bash {"command":"werk stale"}', 2000))
  expect(draw(running, { now: 5200 })).toContain('· 3s')
  expect(draw(running, { now: 9200 })).toContain('· 7s')
  const finished = reduceThread(running, up({ type: 'chat.block', turn: 'ta', id: 't1:result', kind: 'tool_result', text: 'stale cards' }, 5000))
  const html = draw(finished, { now: 9200 })
  expect(html).not.toContain('data-timer')
  expect(html).toContain('3s</span>')
  expect(html).toContain('stale cards')
})

test('a turn ends with its duration and cost, or with its error', () => {
  expect(endLine({ ok: true, durationMs: 12_400, costUsd: 0.04 })).toBe('12s · $0.04')
  expect(endLine({ ok: true, durationMs: null, costUsd: null })).toBe('done')
  expect(endLine({ ok: false, durationMs: 3000, costUsd: null, error: 'the turn was interrupted' })).toBe('the turn was interrupted · 3s')
  expect(endLine({ ok: false, durationMs: null, costUsd: null })).toBe('the turn ended with an error')
  const html = draw(thread(up({ type: 'chat.turn_end', turn: 'ta', ok: true, durationMs: 12_000, costUsd: 0.04 })))
  expect(html).toContain('data-turn-end')
  expect(html).toContain('12s · $0.04')
})

const reply = (turn: string, text: string, ok = true) => [
  up({ type: 'chat.block', turn, id: `${turn}:0`, kind: 'spoken', text }),
  up({ type: 'chat.turn_end', turn, ok, durationMs: 1000, costUsd: null }),
]

test('an offer in the Next line of a finished message draws one button per reply, only under the newest turn', () => {
  const html = draw(thread({ type: 'sent', turn: 'ta', text: 'go' }, ...reply('ta', 'Done.\nNext: reply "go, 1" or "go, 2".')))
  expect(html.match(/data-next-reply=""/g)).toHaveLength(2)
  expect(html).toContain('go, 1</span>')
  expect(html).toContain('go, 2</span>')
  // The next message of the person makes a newer turn, so the buttons go.
  const later = draw(
    thread({ type: 'sent', turn: 'ta', text: 'go' }, ...reply('ta', 'Next: say "merge it"'), { type: 'sent', turn: 'tb', text: 'merge it' }),
  )
  expect(later).not.toContain('data-next-reply')
})

test('a running turn, a failed turn and a quote that is no offer draw no button', () => {
  expect(
    draw(thread({ type: 'sent', turn: 'ta', text: 'go' }, up({ type: 'chat.block', turn: 'ta', id: 'a', kind: 'spoken', text: 'Next: say "x"' }))),
  ).not.toContain('data-next-reply')
  expect(draw(thread({ type: 'sent', turn: 'ta', text: 'go' }, ...reply('ta', 'Next: say "x"', false)))).not.toContain('data-next-reply')
  expect(draw(thread({ type: 'sent', turn: 'ta', text: 'go' }, ...reply('ta', 'the title should say "paused"')))).not.toContain('data-next-reply')
})

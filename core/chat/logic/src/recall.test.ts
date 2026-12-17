import { expect, test } from 'bun:test'
import { formatRecall, rawLines, type RecallLine, type RecallOptions, recallLines, resolveConvo, summarize } from './recall.ts'
import type { ChatKind, ChatLine } from './types.ts'

const line = (text: string, kind: ChatKind = 'spoken', over: Partial<ChatLine> = {}): ChatLine => ({
  speaker: 'person',
  at: '2026-01-01T00:00:00Z',
  session: 's1',
  kind,
  text,
  ...over,
})
const opts = (over: Partial<RecallOptions> = {}): RecallOptions => ({ grep: [], context: 0, tail: undefined, tools: false, thinking: false, ...over })

test('a summary counts the turns of the person, names the sessions and the open card, and the last time', () => {
  const lines = [
    line('The person has the card #pricing open.', 'tooling'),
    line('hi'),
    line('ok', 'spoken', { speaker: 'agent', session: 's2', at: '2026-01-02T00:00:00Z' }),
  ]
  expect(summarize('chat', lines, undefined)).toEqual({
    name: 'chat',
    session: 's2',
    sessions: ['s1', 's2'],
    card: 'pricing',
    turns: 1,
    lastActivity: '2026-01-02T00:00:00Z',
  })
  expect(summarize('empty', [], 's9')).toMatchObject({ session: 's9', sessions: ['s9'], card: '', lastActivity: '' })
  expect(summarize('chat', lines, 's1').sessions).toEqual(['s1', 's2'])
})

test('a reference resolves by session id, card id, name, then session prefix, and an ambiguous one fails', () => {
  const a = { ...summarize('a', [line('x', 'tooling')], 'abc123'), card: 'pricing' }
  const b = { ...summarize('b', [], 'abd456'), card: '' }
  const convos = [a, b]
  expect(resolveConvo(convos, 'abc123')).toEqual({ ok: true, convo: a })
  expect(resolveConvo(convos, '#pricing')).toEqual({ ok: true, convo: a })
  expect(resolveConvo(convos, 'b')).toEqual({ ok: true, convo: b })
  expect(resolveConvo(convos, 'abd')).toEqual({ ok: true, convo: b })
  const ambiguous = resolveConvo(convos, 'ab')
  expect(ambiguous.ok === false && ambiguous.error).toContain('fits 2 conversations')
  const none = resolveConvo(convos, 'zzz')
  expect(none.ok === false && none.error).toContain('no conversation matches')
  expect(resolveConvo(convos, '').ok).toBe(false)
})

test('recall hides tool lines, thinking and unreadable lines unless asked, and keeps whole-log positions', () => {
  const lines: RecallLine[] = [line('one'), line('ran', 'tool_call'), line('', 'unreadable'), line('two'), line('mm', 'thinking' as never)]
  expect(recallLines(lines, opts()).map((e) => e.position)).toEqual([0, 3])
  expect(recallLines(lines, opts({ tools: true })).map((e) => e.position)).toEqual([0, 1, 3])
  expect(recallLines(lines, opts({ thinking: true })).map((e) => e.position)).toEqual([0, 3, 4])
})

test('grep terms are case-insensitive and all must match, context adds messages on each side, and tail keeps the last', () => {
  const lines = [line('Alpha'), line('beta'), line('ALPHA beta'), line('gamma'), line('delta')]
  expect(recallLines(lines, opts({ grep: ['alpha'] })).map((e) => e.position)).toEqual([0, 2])
  expect(recallLines(lines, opts({ grep: ['alpha', 'BETA'] })).map((e) => e.position)).toEqual([2])
  expect(recallLines(lines, opts({ grep: ['alpha', 'BETA'], context: 1 })).map((e) => e.position)).toEqual([1, 2, 3])
  expect(recallLines(lines, opts({ tail: 2 })).map((e) => e.position)).toEqual([3, 4])
})

test('the printed form shows the position, cuts long text and says when nothing matches', () => {
  expect(formatRecall([], 10)).toBe('no messages\n')
  const text = formatRecall([{ position: 7, line: line('abcdefghij', 'spoken', { session: 'abcdefghijkl' }) }], 4)
  expect(text).toBe('[7] person 2026-01-01T00:00:00Z spoken abcdefgh\nabcd… (6 more characters)\n')
})

test('a raw transcript gives text, thinking, tool calls and tool results of Claude Code, and skips what it cannot read', () => {
  const file = [
    JSON.stringify({ type: 'user', timestamp: 't1', sessionId: 's', message: { content: 'hello' } }),
    'not json',
    JSON.stringify({ type: 'summary' }),
    JSON.stringify({
      type: 'assistant',
      timestamp: 't2',
      sessionId: 's',
      message: {
        content: [
          { type: 'text', text: 'hi' },
          { type: 'thinking', thinking: 'hmm' },
          { type: 'tool_use', name: 'Bash', input: { command: 'ls' } },
        ],
      },
    }),
    JSON.stringify({
      type: 'user',
      message: {
        content: [
          { type: 'tool_result', content: 'out' },
          { type: 'tool_result', content: [1] },
        ],
      },
    }),
    '',
  ].join('\n')
  expect(rawLines(file).map((l) => [l.speaker, l.kind, l.text])).toEqual([
    ['person', 'spoken', 'hello'],
    ['agent', 'spoken', 'hi'],
    ['agent', 'thinking', 'hmm'],
    ['agent', 'tool_call', 'Bash {"command":"ls"}'],
    ['person', 'tool_result', 'out'],
    ['person', 'tool_result', '[1]'],
  ])
})

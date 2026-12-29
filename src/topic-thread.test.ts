// #chat-assistant-topics: the view of one topic reads the whole chat log. A line left out or
// taken from another topic looks like a correct thread and nothing throws, so the module is
// pure code under the 90% gate.
import { describe, expect, test } from 'bun:test'
import type { ChatMessage } from './agent.ts'
import { lastTopicNumber, topicMark, topicNamed, topicThread } from './topic-thread.ts'

let n = 0
const line = (from: ChatMessage['from'], text: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  at: new Date(Date.UTC(2026, 0, 1, 0, 0, ++n)).toISOString(),
  from,
  text,
  own: true,
  ...extra,
})

const t1 = { id: 't1', slug: 'layout' }
const t2 = { id: 't2', slug: 'retries' }

const log: ChatMessage[] = [
  line('you', 'compare the layouts', { turn: 'a' }),
  line('agent', '[t1 layout] Started.', { turn: 'a', topic: t1 }),
  line('tool', 'Agent [t1] compare', { turn: 'a', topic: { id: 't1' } }),
  line('tool', 'Bash ls', { turn: 'a' }),
  line('result', 'a.txt', { turn: 'a' }),
  line('system', '3s · 10 tokens', { turn: 'a', done: true }),
  line('you', 'and the retries?', { turn: 'b' }),
  line('agent', '[t2 retries] Two retries.', { turn: 'b', topic: t2 }),
  line('result', 'Option B', { turn: 'b', answer: true }),
  line('system', '◀ compare', { turn: 'late-1', late: true, topic: { id: 't1' } }),
  line('agent', '[t1 layout] The grid wins.', { topic: t1 }),
  line('you', 'keep it', { turn: 'c', topic: t1 }),
  line('agent', '[t2 retries] Unrelated news.', { turn: 'c', topic: t2 }),
  line('you', 'two points at once', { turn: 'd' }),
  line('agent', '[t1 layout] First.', { turn: 'd', topic: t1 }),
  line('agent', '[t2 retries] Second.', { turn: 'd', topic: t2 }),
  line('you', 'no reply yet', { turn: 'e' }),
  line('you', 'an old line with no turn'),
]

const texts = (id: string) => topicThread(log, id).messages.map((m) => m.text)

describe('the lines of one topic', () => {
  test("are its blocks, calls and late results, with the person's messages that it answers", () => {
    expect(texts('t1')).toEqual([
      'compare the layouts',
      '[t1 layout] Started.',
      'Agent [t1] compare',
      '◀ compare',
      '[t1 layout] The grid wins.',
      'keep it',
      'two points at once',
      '[t1 layout] First.',
    ])
  })

  test("a message sent from a topic's view stays in that topic, also when the reply names another", () => {
    expect(texts('t2')).not.toContain('keep it')
    expect(texts('t2')).toContain('[t2 retries] Unrelated news.')
  })

  test('a message that the reply answers under two topics shows in both, and so does an answer to a question', () => {
    expect(texts('t2')).toEqual([
      'and the retries?',
      '[t2 retries] Two retries.',
      'Option B',
      '[t2 retries] Unrelated news.',
      'two points at once',
      '[t2 retries] Second.',
    ])
  })

  test('a message filed by a line of its own stays in that topic, also when the reply names another', () => {
    const filed = [
      line('you', 'go on', { turn: 'm' }),
      line('system', '', { turn: 'm', topic: { id: 't1' } }),
      line('agent', '[t2 retries] Other news.', { turn: 'm', topic: t2 }),
      line('result', 'Option A', { turn: 'm', answer: true }),
    ]
    expect(topicThread(filed, 't2').messages.map((m) => m.text)).toEqual(['[t2 retries] Other news.'])
    expect(topicThread(filed, 't1').messages.map((m) => m.text)).toEqual(['go on', 'Option A'])
  })

  test('a line of a subagent gives its turn no topic', () => {
    const leaked = [
      line('you', 'hello', { turn: 'z', own: undefined }),
      line('system', '◀ x', { turn: 'z', late: true, own: undefined }),
      line('tool', 'Bash cat', { turn: 'z', own: undefined, topic: undefined }),
    ]
    expect(topicThread(leaked, 't1').messages).toEqual([])
  })

  test('covers the whole log, not only its last 200 lines', () => {
    const long = [log[0], log[1], ...Array.from({ length: 500 }, (_, i) => line('agent', `${i}`, { topic: t2 }))]
    expect(topicThread(long, 't1').messages).toEqual([log[0], log[1]])
  })

  test("names the topic by its latest slug, and gives the time of the person's last message", () => {
    const thread = topicThread(log, 't1')
    expect(thread.topic).toEqual(t1)
    expect(thread.lastSaid).toBe(log.at(-1)!.at)
    expect(topicThread([], 't9')).toEqual({ topic: { id: 't9' }, messages: [], lastSaid: null })
    expect(topicNamed([...log, line('agent', 'x', { topic: { id: 't1', slug: 'grid' } })], 't1').slug).toBe('grid')
  })

  test('a reply that ends after a second message was sent stays above that message', () => {
    const queued = [
      line('you', 'first', { turn: 'q1', topic: t1 }),
      line('you', 'second, sent while the first runs', { turn: 'q2', topic: t1 }),
      line('agent', '[t1 layout] Answer to the first.', { turn: 'q1', topic: t1 }),
      line('agent', '[t1 layout] No turn.', { topic: t1 }),
      line('agent', '[t1 layout] Answer to the second.', { turn: 'q2', topic: t1 }),
    ]
    expect(topicThread(queued, 't1').messages.map((m) => m.text)).toEqual([
      'first',
      '[t1 layout] Answer to the first.',
      'second, sent while the first runs',
      '[t1 layout] Answer to the second.',
      '[t1 layout] No turn.',
    ])
  })

  test('a mark files a stored message with no topic, and shows no line of its own', () => {
    const said = line('you', 'make it four', { turn: 'm1' })
    const mark = topicMark([said], 'm1', 't2')!
    expect(mark).toEqual({ at: said.at, from: 'system', text: '', turn: 'm1', topic: { id: 't2' }, own: true })
    expect(topicThread([said], 't2').messages).toEqual([])
    expect(topicThread([said, mark], 't2').messages).toEqual([said])
    expect(topicMark([{ ...said, topic: t2 }], 'm1', 't2')).toBeUndefined()
    expect(topicMark([said], 'other', 't2')).toBeUndefined()
  })

  test('the highest counter is the last topic taken', () => {
    expect(lastTopicNumber([])).toBe(0)
    expect(lastTopicNumber([...log, line('agent', 'x', { topic: { id: 't12' } }), line('agent', 'y', { topic: t1 })])).toBe(12)
  })
})

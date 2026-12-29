// #chat-assistant-topics: which topic each line of the whole chat stands under. A line under
// the wrong topic looks like a correct block and nothing throws, so the module is pure code
// under the 90% gate.
import { describe, expect, test } from 'bun:test'
import { topicBlocks, topicOfStream } from '../web/topic-blocks.js'

type Line = { kind: string; turn?: string; topic?: { id: string; slug?: string }; end?: boolean }

const t1 = { id: 't1', slug: 'layout' }
const t2 = { id: 't2', slug: 'retries' }
const line = (kind: string, more: Omit<Line, 'kind'> = {}): Line => ({ kind, ...more })
const you = (turn: string, topic?: Line['topic']) => line('you', { turn, ...(topic ? { topic } : {}) })
const reply = (turn: string | undefined, topic?: Line['topic']) => line('reply', { turn, topic })
const other = (turn?: string, end?: boolean) => line('other', { turn, end })
const ids = (lines: Line[]) => topicBlocks(lines).map((b: { id?: string }) => b.id ?? '-')

describe('a message of the person', () => {
  test('has no topic while no reply has arrived, and so has the line above its reply', () => {
    expect(ids([you('a')])).toEqual(['-'])
    expect(ids([you('a'), other('a')])).toEqual(['-', '-'])
  })

  test('takes the topic of the first reply block once it arrives, and the lines between follow', () => {
    expect(ids([you('a'), other('a'), reply('a', t1), other('a', true)])).toEqual(['t1', 't1', 't1', 't1'])
  })

  test('takes the first of several reply blocks, and each block keeps its own', () => {
    expect(ids([you('a'), reply('a', t1), reply('a', t2), other('a', true)])).toEqual(['t1', 't1', 't2', 't2'])
  })

  test('takes the topic of a call while no block has one, then the block wins', () => {
    const call = line('call', { turn: 'a', topic: { id: 't2' } })
    expect(ids([you('a'), call])).toEqual(['t2', 't2'])
    expect(ids([you('a'), call, reply('a', t1)])).toEqual(['t1', 't2', 't1'])
  })

  test('takes no topic from a reply with no prefix', () => {
    expect(ids([you('a'), reply('a'), other('a', true)])).toEqual(['-', '-', '-'])
  })

  test('keeps the topic it was sent under, whatever the reply names', () => {
    expect(ids([you('a', t1), reply('a', t2), other('a', true)])).toEqual(['t1', 't2', 't2'])
    expect(ids([you('a', t1)])).toEqual(['t1'])
  })

  test('takes no topic from the reply to another message', () => {
    expect(ids([you('a'), you('b'), reply('b', t2)])).toEqual(['-', 't2', 't2'])
    expect(ids([line('you'), line('you'), reply(undefined, t2)])).toEqual(['-', 't2', 't2'])
  })
})

describe('a late result and a reply with no message', () => {
  test('a result between two messages is a block of its own topic', () => {
    const late = line('late', { turn: 'late-1', topic: { id: 't2' } })
    const lines = [you('a'), reply('a', t1), late, you('b'), reply('b', t1)]
    expect(ids(lines)).toEqual(['t1', 't1', 't2', 't1', 't1'])
    expect(topicBlocks(lines).map((b: { first: boolean }) => b.first)).toEqual([true, false, true, true, false])
  })

  test('a result with no topic has none, and takes none from a neighbour', () => {
    const late = line('late', { turn: 'late-1' })
    expect(ids([reply('a', t1), late, reply('b', t1)])).toEqual(['t1', '-', 't1'])
  })

  test('the lines of a reply that the agent started itself take its topic, up to its end line', () => {
    const lines = [other(), line('call'), reply(undefined, t1), other(undefined, true), other()]
    expect(ids(lines)).toEqual(['t1', 't1', 't1', 't1', '-'])
  })

  test('a line or a call with no topic between two parts of one topic joins them', () => {
    const late = line('late', { turn: 'late-1', topic: { id: 't1' } })
    expect(ids([reply('a', t1), other(), line('call'), late])).toEqual(['t1', 't1', 't1', 't1'])
    expect(ids([reply('a', t1), other(), reply('b', t2)])).toEqual(['t1', '-', 't2'])
    expect(ids([reply('a', t1), line('late', { turn: 'late-2' }), other(), late])).toEqual(['t1', '-', '-', 't1'])
    expect(ids([reply('a', t1), you('b'), other('b'), late])).toEqual(['t1', '-', '-', 't1'])
  })

  test('a line of a turn ends the run of lines with none', () => {
    expect(ids([other(), you('a'), other(), reply(undefined, t1)])).toEqual(['-', '-', 't1', 't1'])
  })
})

describe('the blocks', () => {
  test('mark their first and last line, run over turns, and take the latest slug of their id', () => {
    const lines = [you('a'), reply('a', { id: 't1', slug: 'old' }), you('b', { id: 't1' }), reply('b', t1), you('c', t2)]
    expect(topicBlocks(lines)).toEqual([
      { id: 't1', slug: 'layout', first: true, last: false },
      { id: 't1', slug: 'layout', first: false, last: false },
      { id: 't1', slug: 'layout', first: false, last: false },
      { id: 't1', slug: 'layout', first: false, last: true },
      { id: 't2', slug: 'retries', first: true, last: true },
    ])
    expect(topicBlocks([you('a')])).toEqual([{ first: false, last: false }])
  })

  test('a reply that still streams names its topic by its prefix', () => {
    expect(topicOfStream('[t3 pipeline-view] Half of')).toEqual({ id: 't3', slug: 'pipeline-view' })
    expect(topicOfStream('  [t3] Half')).toEqual({ id: 't3' })
    expect(topicOfStream('[t3 pipe')).toBeUndefined()
    expect(topicOfStream('see [t3]')).toBeUndefined()
    expect(topicOfStream(undefined)).toBeUndefined()
  })
})

// #chat-assistant-topics: the program reads the topic prefix of each assistant reply block
// into a field, and the pane draws each topic in a stable colour. A wrong parse files a block
// under the wrong topic and nothing throws, so both modules are pure code under the 90% gate.
import { describe, expect, test } from 'bun:test'
import { lateResultLine, parseNotification, splitTopicBlocks, topicOf, withoutTopic } from './topics.ts'
import { stripTopic, textUnder, TOPIC_COLOURS, topicChip, topicOfText, topicSlot } from '../web/topics.js'

describe('the topic of a block', () => {
  test('a prefix with a slug gives the id and the slug', () => {
    expect(topicOf('[t1 board-layout] Two prototypers run.')).toEqual({ id: 't1', slug: 'board-layout' })
  })

  test('a prefix with no slug gives the id alone', () => {
    expect(topicOf('[t12] compare layouts')).toEqual({ id: 't12' })
  })

  test('leading space is allowed, text with no prefix has no topic', () => {
    expect(topicOf('  [t2 retries] ok')).toEqual({ id: 't2', slug: 'retries' })
    expect(topicOf('No topic here [t1 x]')).toBeUndefined()
    expect(topicOf('[x1 nope] text')).toBeUndefined()
  })

  test('the prefix comes off the text the pane shows', () => {
    expect(withoutTopic('[t1 board-layout] Two prototypers run.')).toBe('Two prototypers run.')
    expect(withoutTopic('plain')).toBe('plain')
  })
})

describe('a reply that touches two topics', () => {
  test('is cut into one block per topic, each keeping its prefix', () => {
    const blocks = splitTopicBlocks('[t1 board-layout] The grid is done.\nIt has two columns.\n[t2 retries] Sent to the map manager.')
    expect(blocks).toEqual([
      { topic: { id: 't1', slug: 'board-layout' }, text: '[t1 board-layout] The grid is done.\nIt has two columns.' },
      { topic: { id: 't2', slug: 'retries' }, text: '[t2 retries] Sent to the map manager.' },
    ])
  })

  test('text before the first prefix is a block with no topic', () => {
    expect(splitTopicBlocks('Two things.\n[t3 export] Started a researcher.')).toEqual([
      { text: 'Two things.' },
      { topic: { id: 't3', slug: 'export' }, text: '[t3 export] Started a researcher.' },
    ])
  })

  test('a reply with no prefix stays one block with no topic', () => {
    expect(splitTopicBlocks('Just words.')).toEqual([{ text: 'Just words.' }])
  })

  test('a prefix in the middle of a line does not cut the block', () => {
    expect(splitTopicBlocks('[t1 a] see [t2 b] later')).toEqual([{ topic: { id: 't1', slug: 'a' }, text: '[t1 a] see [t2 b] later' }])
  })
})

describe('a task notification', () => {
  const xml =
    '<task-notification>\n<task-id>a13</task-id>\n<tool-use-id>toolu_01</tool-use-id>\n<output-file>/tmp/x</output-file>\n' +
    '<status>completed</status>\n<summary>Agent "compare layouts" completed</summary>\n</task-notification>'

  test('gives the task, the call, the status and the summary', () => {
    expect(parseNotification(xml)).toEqual({
      taskId: 'a13',
      toolUseId: 'toolu_01',
      status: 'completed',
      summary: 'Agent "compare layouts" completed',
    })
  })

  test('text with no notification gives nothing, a bare one gives an empty notice', () => {
    expect(parseNotification('hello')).toBeUndefined()
    expect(parseNotification('<task-notification></task-notification>')).toEqual({})
  })

  test('the late line names what ended, without its topic prefix, and a status that is not success', () => {
    expect(lateResultLine('[t1] compare layouts', { status: 'completed' })).toBe('◀ compare layouts')
    expect(lateResultLine('[t1] compare layouts', { status: 'failed' })).toBe('◀ compare layouts (failed)')
    expect(lateResultLine(undefined, { summary: 'Agent done' })).toBe('◀ Agent done')
    expect(lateResultLine(undefined, {})).toBe('◀ A background task')
  })
})

describe('the pane draws a topic', () => {
  test('each counter takes a fixed slot, and the slots repeat', () => {
    expect(topicSlot('t1')).toBe(1)
    expect(topicSlot('t6')).toBe(6)
    expect(topicSlot(`t${TOPIC_COLOURS + 1}`)).toBe(1)
    expect(topicSlot('nonsense')).toBe(1)
    expect(topicSlot(undefined)).toBe(1)
  })

  test('the chip shows the id and the slug in the slot colour, and no topic draws nothing', () => {
    expect(topicChip({ id: 't2', slug: 'retries' })).toBe('<span class="topic-chip topic-c2" data-topic="t2">t2 retries</span>')
    expect(topicChip({ id: 't3' })).toBe('<span class="topic-chip topic-c3" data-topic="t3">t3</span>')
    expect(topicChip(undefined)).toBe('')
    expect(topicChip({ id: 't1', slug: '<b>' })).toContain('&lt;b&gt;')
  })

  test("a task's description gives its topic, so the pane counts what runs under one", () => {
    expect(topicOfText('[t5] topic threading options')).toEqual({ id: 't5' })
    expect(topicOfText('no prefix [t1]')).toBeUndefined()
    expect(topicOfText(undefined)).toBeUndefined()
  })

  test('a reply that still streams shows only the part under the topic', () => {
    const reply = 'Two things.\n[t1 layout] The grid.\nTwo columns.\n[t2 retries] Three.'
    expect(textUnder(reply, 't1')).toBe('The grid.\nTwo columns.')
    expect(textUnder(reply, 't2')).toBe('Three.')
    expect(textUnder('[t1 lay', 't1')).toBe('')
    expect(textUnder(undefined, 't1')).toBe('')
  })

  test('the prefix comes off the shown text', () => {
    expect(stripTopic('[t1 board-layout] Done.')).toBe('Done.')
    expect(stripTopic(undefined)).toBe('')
  })
})

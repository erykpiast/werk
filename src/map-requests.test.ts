// #map-manager: the queue of map requests. A wrong fold starts two requests at once or skips
// one, and nothing throws, so this is pure code under the 90% gate.
import { describe, expect, test } from 'bun:test'
import {
  foldQueue,
  nextRequest,
  nextRequestId,
  parseQueue,
  type QueueLine,
  requestPrompt,
  requestTurn,
  runningRequest,
  spanText,
} from './map-requests.ts'

const req = (id: string, extra: object = {}): QueueLine => ({
  type: 'request',
  id,
  at: 'now',
  brief: `brief ${id}`,
  convo: 'assistant',
  ...extra,
})
const at = 'now'

describe('the queue', () => {
  test('requests wait in arrival order, and the oldest goes first', () => {
    const q = foldQueue([req('r1'), req('r2')])
    expect(q.map((r) => [r.id, r.state])).toEqual([
      ['r1', 'waiting'],
      ['r2', 'waiting'],
    ])
    expect(nextRequest(q)?.id).toBe('r1')
  })

  test('no request starts while one runs', () => {
    const q = foldQueue([req('r1'), req('r2'), { type: 'started', id: 'r1', at }])
    expect(runningRequest(q)?.id).toBe('r1')
    expect(nextRequest(q)).toBeUndefined()
  })

  test('the next request starts after the one before it is done', () => {
    const q = foldQueue([req('r1'), req('r2'), { type: 'started', id: 'r1', at }, { type: 'done', id: 'r1', at, outcome: 'reply' }])
    expect(nextRequest(q)?.id).toBe('r2')
  })

  test('a start or an end of an unknown request, and a second request with one id, change nothing', () => {
    const q = foldQueue([
      req('r1'),
      { type: 'started', id: 'rX', at },
      { type: 'done', id: 'rY', at, outcome: 'exit' },
      req('r1', { brief: 'other' }),
    ])
    expect(q).toHaveLength(1)
    expect(q[0].brief).toBe('brief r1')
    expect(q[0].state).toBe('waiting')
  })

  test('an empty queue has nothing next, and a new id counts every request so far', () => {
    expect(nextRequest([])).toBeUndefined()
    expect(nextRequestId([])).toBe('r1')
    expect(nextRequestId(foldQueue([req('r1'), req('r2')]))).toBe('r3')
  })

  test('the file text parses line by line, skipping a line that is not JSON', () => {
    const text = `${JSON.stringify(req('r1'))}\nnot json\n\n${JSON.stringify({ type: 'started', id: 'r1', at })}\n`
    expect(parseQueue(text)).toHaveLength(2)
  })
})

describe('the request the manager reads', () => {
  test('names the brief, the conversation, the topic and the command that reads the span', () => {
    const text = requestPrompt({ id: 'r4', at, brief: 'Retries are three', convo: 'assistant', from: 10, to: 14, topic: 't2' })
    expect(text).toContain('Map request r4 (topic t2) from the conversation "assistant".')
    expect(text).toContain('Brief: Retries are three')
    expect(text).toContain('messages 10 to 14')
    expect(text).toContain('werk recall assistant --from 10 --to 14')
  })

  test('a request with no span points at all messages', () => {
    const text = requestPrompt({ id: 'r1', at, brief: 'x', convo: 'main' })
    expect(text).toContain('Pointer: all messages')
    expect(text.endsWith('werk recall main')).toBe(true)
  })

  test('a span with one bound says which', () => {
    expect(spanText({ from: 3 })).toBe('messages from 3')
    expect(spanText({ to: 9 })).toBe('messages up to 9')
  })

  test('each request has a turn name of its own', () => {
    expect(requestTurn('r7')).toBe('map-request-r7')
  })
})

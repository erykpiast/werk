import { expect, test } from 'bun:test'
import { encodeBoardFrame, encodeChangeFrame, encodeChatFrame, encodeFrame, encodePipelineFrame, parseFrames, resumePosition } from './sse.ts'

test('a frame carries the position after its event and the event as JSON', () => {
  expect(encodeFrame(3, { type: 'a:b' })).toBe('id: 3\ndata: {"type":"a:b"}\n\n')
})

test('whole frames parse and the unfinished rest waits for more text', () => {
  const first = parseFrames('', 'id: 1\ndata: {"n":1}\n\nid: 2\ndata: {"n"')
  expect(first.frames).toEqual([{ id: 1, data: '{"n":1}' }])
  const second = parseFrames(first.rest, ':2}\n\n')
  expect(second.frames).toEqual([{ id: 2, data: '{"n":2}' }])
  expect(second.rest).toBe('')
})

test('a comment line, or a frame with no id or no data, gives nothing', () => {
  expect(parseFrames('', ': ping\n\n').frames).toEqual([])
  expect(parseFrames('', 'data: x\n\n').frames).toEqual([])
  expect(parseFrames('', 'id: 4\n\n').frames).toEqual([])
  expect(parseFrames('', 'id: nope\ndata: x\n\n').frames).toEqual([])
})

test('a frame with several data lines joins them with newlines', () => {
  expect(parseFrames('', 'id: 1\ndata: a\ndata: b\n\n').frames).toEqual([{ id: 1, data: 'a\nb' }])
})

test('a stream resumes from the query, then the header, then the start', () => {
  expect(resumePosition('5', '9')).toBe(5)
  expect(resumePosition(null, '9')).toBe(9)
  expect(resumePosition(null, null)).toBe(0)
  expect(resumePosition('', null)).toBe(0)
  expect(resumePosition('abc', '7')).toBe(7)
  expect(resumePosition('-1', null)).toBe(0)
  expect(resumePosition('1.5', null)).toBe(0)
})

test('a live chat frame has an event name and no position, and it parses beside the log frames', () => {
  expect(encodeChatFrame({ type: 'chat.token' })).toBe('event: chat\ndata: {"type":"chat.token"}\n\n')
  const parsed = parseFrames('', `${encodeFrame(1, { a: 1 })}${encodeChatFrame({ b: 2 })}event: chat\n\n`)
  expect(parsed.frames).toEqual([
    { id: 1, data: '{"a":1}' },
    { id: null, event: 'chat', data: '{"b":2}' },
  ])
})

test('the pipeline signal is a frame of its own kind with no event in it, and it parses as a live frame', () => {
  const frame = encodePipelineFrame()
  expect(frame).toBe('event: pipeline\ndata: {}\n\n')
  expect(parseFrames('', frame).frames).toEqual([{ id: null, event: 'pipeline', data: '{}' }])
})

test('the change signal is a frame of its own kind with no event in it, and it parses as a live frame', () => {
  const frame = encodeChangeFrame()
  expect(frame).toBe('event: change\ndata: {}\n\n')
  expect(parseFrames('', frame).frames).toEqual([{ id: null, event: 'change', data: '{}' }])
})

test('the board signal is a frame of its own kind with no event in it, and it parses as a live frame', () => {
  const frame = encodeBoardFrame()
  expect(frame).toBe('event: board\ndata: {}\n\n')
  expect(parseFrames('', frame).frames).toEqual([{ id: null, event: 'board', data: '{}' }])
})

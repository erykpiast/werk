import { expect, test } from 'bun:test'
import type { HarnessEvent } from '@werk/harness-port'
import { idleTurn, reduce, startTurn } from './reduce.ts'

const AT = '2026-01-01T00:00:00.000Z'
const step = (state: ReturnType<typeof startTurn>, event: HarnessEvent, now = 3000) => reduce(state, event, 'chat', 't1', now, AT)

test('a block start sets the state the header shows, with the seconds so far', () => {
  const begun = startTurn(1000)
  expect(step(begun, { type: 'block_start', id: 'm:0', block: 'thinking' }).updates).toEqual([
    { type: 'chat.status', conversation: 'chat', turn: 't1', state: 'thinking', seconds: 2, tokens: 0 },
  ])
  expect(step(begun, { type: 'block_start', id: 'm:1', block: 'tool_use' }).state.state).toBe('running a tool')
  expect(step(begun, { type: 'block_start', id: 'm:2', block: 'text' }).state.state).toBe('writing')
})

test('a streamed token is a live update and writes no line', () => {
  const out = step(startTurn(0), { type: 'delta', id: 'm:1', text: 'he' })
  expect(out.updates).toEqual([{ type: 'chat.token', conversation: 'chat', turn: 't1', id: 'm:1', text: 'he' }])
  expect(out.lines).toEqual([])
})

test('the tokens add up across messages, and a lower count starts a new message', () => {
  let state = startTurn(0)
  state = step(state, { type: 'usage', outputTokens: 10 }).state
  state = step(state, { type: 'usage', outputTokens: 25 }).state
  expect(state.tokens).toBe(25)
  const next = step(state, { type: 'usage', outputTokens: 5 })
  expect(next.state.tokens).toBe(30)
  expect(next.updates[0]).toMatchObject({ type: 'chat.status', tokens: 30 })
})

test('a finished text block keeps the id of its tokens and makes a spoken line', () => {
  const out = step(startTurn(0), { type: 'text', id: 'm:1', text: 'hello' })
  expect(out.updates).toEqual([{ type: 'chat.block', conversation: 'chat', turn: 't1', id: 'm:1', kind: 'spoken', text: 'hello' }])
  expect(out.lines).toEqual([{ speaker: 'agent', at: AT, kind: 'spoken', text: 'hello', turn: 't1' }])
})

test('a finished text block with no id gets one of its own in order', () => {
  const first = step(startTurn(0), { type: 'text', text: 'a' })
  const second = step(first.state, { type: 'text', text: 'b' })
  expect(first.updates[0]).toMatchObject({ id: 'block-1' })
  expect(second.updates[0]).toMatchObject({ id: 'block-2' })
})

test('a tool call keeps its input and a tool result keeps its text, each as a line', () => {
  const call = step(startTurn(0), { type: 'tool_call', id: 't1', name: 'Bash', input: { command: 'ls' } })
  expect(call.lines).toEqual([{ speaker: 'agent', at: AT, kind: 'tool_call', text: 'Bash {"command":"ls"}', turn: 't1' }])
  expect(call.updates.map((u) => u.type)).toEqual(['chat.block', 'chat.status'])
  expect(call.state.state).toBe('running a tool')
  const result = step(call.state, { type: 'tool_result', id: 't1', text: 'a.txt', error: false })
  expect(result.lines).toEqual([{ speaker: 'agent', at: AT, kind: 'tool_result', text: 'a.txt', turn: 't1' }])
  expect(result.updates[0]).toMatchObject({ type: 'chat.block', id: 't1:result', kind: 'tool_result' })
})

test('the end of a turn gives its duration and cost and clears the turn', () => {
  const out = step(startTurn(1000), { type: 'end', ok: true, costUsd: 0.5 }, 4000)
  expect(out.updates).toEqual([{ type: 'chat.turn_end', conversation: 'chat', turn: 't1', ok: true, durationMs: 3000, costUsd: 0.5 }])
  expect(out.state).toEqual(idleTurn())
  const given = step(startTurn(1000), { type: 'end', ok: false, costUsd: null, durationMs: 10, error: 'boom' })
  expect(given.updates[0]).toEqual({
    type: 'chat.turn_end',
    conversation: 'chat',
    turn: 't1',
    ok: false,
    durationMs: 10,
    costUsd: null,
    error: 'boom',
  })
  expect(step(idleTurn(), { type: 'end', ok: true, costUsd: null }).updates[0]).toMatchObject({ durationMs: 0 })
})

test('an event that is no part of the thread gives nothing', () => {
  const out = step(startTurn(0), { type: 'session', sessionId: 's' })
  expect(out).toEqual({ state: startTurn(0), updates: [], lines: [] })
  expect(step(startTurn(0), { type: 'ask', id: 'a', tool: 'Bash', input: {} }).updates).toEqual([])
})

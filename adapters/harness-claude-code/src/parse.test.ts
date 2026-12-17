import { expect, test } from 'bun:test'
import {
  answerLine,
  claudeArgs,
  interruptLine,
  newParseContext,
  parseLine,
  sessionPermissions,
  splitLines,
  suggestionsOf,
  userMessageLine,
} from './parse.ts'

test('complete lines come out and the unfinished tail waits for the next chunk', () => {
  expect(splitLines('', 'a\nb\nc')).toEqual({ lines: ['a', 'b'], rest: 'c' })
  expect(splitLines('c', 'd\n')).toEqual({ lines: ['cd'], rest: '' })
  expect(splitLines('', '\n\nx\n')).toEqual({ lines: ['x'], rest: '' })
})

test('an init line that names slash commands gives them without the slash', () => {
  const line = (commands: unknown) => JSON.stringify({ type: 'system', subtype: 'init', session_id: 's1', slash_commands: commands })
  expect(parseLine(line(['compact', '/review', '', 4]))).toEqual([{ type: 'session', sessionId: 's1', commands: ['compact', 'review'] }])
  expect(parseLine(line([]))).toEqual([{ type: 'session', sessionId: 's1', commands: [] }])
})

test('a session init line gives the session id', () => {
  expect(parseLine('{"type":"system","subtype":"init","session_id":"s1"}')).toEqual([{ type: 'session', sessionId: 's1' }])
  expect(parseLine('{"type":"system","subtype":"other"}')).toEqual([])
})

test('an assistant message gives its text blocks and tool calls in order', () => {
  const line = JSON.stringify({
    type: 'assistant',
    message: {
      content: [{ type: 'text', text: 'hi' }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }, { type: 'thinking' }],
    },
  })
  expect(parseLine(line)).toEqual([
    { type: 'text', text: 'hi' },
    { type: 'tool_call', id: 't1', name: 'Bash', input: { command: 'ls' } },
  ])
  expect(parseLine('{"type":"assistant","message":{}}')).toEqual([])
})

test('a tool result gives its text from a string or from text parts, and its error flag', () => {
  const result = (content: unknown, is_error?: boolean) =>
    parseLine(JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content, is_error }] } }))
  expect(result('plain')).toEqual([{ type: 'tool_result', id: 't1', text: 'plain', error: false }])
  expect(result([{ type: 'text', text: 'a' }, { type: 'image' }, { type: 'text', text: 'b' }], true)).toEqual([
    { type: 'tool_result', id: 't1', text: 'ab', error: true },
  ])
  expect(result(undefined)).toEqual([{ type: 'tool_result', id: 't1', text: '', error: false }])
  expect(parseLine('{"type":"user","message":{"content":[{"type":"text"}]}}')).toEqual([])
})

test('a can_use_tool request gives an ask and another request gives nothing', () => {
  const request = (subtype: string) =>
    parseLine(JSON.stringify({ type: 'control_request', request_id: 'r1', request: { subtype, tool_name: 'Bash', input: { command: 'x' } } }))
  expect(request('can_use_tool')).toEqual([{ type: 'ask', id: 'r1', tool: 'Bash', input: { command: 'x' } }])
  expect(request('interrupt')).toEqual([])
})

test('a result gives the end of a turn with its cost, and an error result gives the reason', () => {
  expect(parseLine('{"type":"result","subtype":"success","is_error":false,"total_cost_usd":0.5}')).toEqual([{ type: 'end', ok: true, costUsd: 0.5 }])
  expect(parseLine('{"type":"result","subtype":"success"}')).toEqual([{ type: 'end', ok: true, costUsd: null }])
  expect(parseLine('{"type":"result","subtype":"error_max_turns"}')).toEqual([{ type: 'end', ok: false, costUsd: null, error: 'error_max_turns' }])
  expect(parseLine('{"type":"result","subtype":"success","is_error":true,"result":"no login"}')).toEqual([
    { type: 'end', ok: false, costUsd: null, error: 'no login' },
  ])
  expect(parseLine('{"type":"result"}')).toEqual([{ type: 'end', ok: false, costUsd: null, error: 'the agent reported an error' }])
})

test('a line that is not JSON, or a type werk does not read, gives no event', () => {
  expect(parseLine('warning: something')).toEqual([])
  expect(parseLine('null')).toEqual([])
  expect(parseLine('{"type":"stream_event"}')).toEqual([])
})

test('a user message is one JSON line', () => {
  expect(JSON.parse(userMessageLine('hi'))).toEqual({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: 'hi' }] } })
  expect(userMessageLine('hi').endsWith('\n')).toBe(true)
})

test('an allow echoes the input of the call and a deny carries a message', () => {
  expect(JSON.parse(answerLine('r1', true, { a: 1 })).response).toEqual({
    subtype: 'success',
    request_id: 'r1',
    response: { behavior: 'allow', updatedInput: { a: 1 } },
  })
  expect(JSON.parse(answerLine('r1', true, undefined)).response.response.updatedInput).toEqual({})
  expect(JSON.parse(answerLine('r1', false, {})).response.response).toEqual({ behavior: 'deny', message: 'denied' })
})

test('the arguments name the streaming formats, and add tools and resume only when asked', () => {
  const base = claudeArgs({})
  expect(base).toContain('stream-json')
  expect(base).not.toContain('--resume')
  expect(base).not.toContain('--allowedTools')
  const full = claudeArgs({ allowedTools: ['Bash', 'Read'], resume: 's1' })
  expect(full.slice(-4)).toEqual(['--allowedTools', 'Bash,Read', '--resume', 's1'])
})

test('an appended system prompt and handed subagents become their own arguments, before the resume', () => {
  const args = claudeArgs({
    appendSystemPrompt: '# rules',
    agents: { scope: { description: 'd', prompt: 'p', tools: ['Read'] } },
    resume: 's1',
  })
  expect(args.slice(-6)).toEqual([
    '--append-system-prompt',
    '# rules',
    '--agents',
    '{"scope":{"description":"d","prompt":"p","tools":["Read"]}}',
    '--resume',
    's1',
  ])
  const none = claudeArgs({ appendSystemPrompt: '', agents: {} })
  expect(none).not.toContain('--append-system-prompt')
  expect(none).not.toContain('--agents')
})

test('a streamed block gives its start and its text pieces under the id its finished block gets', () => {
  const ctx = newParseContext()
  const stream = (event: unknown) => parseLine(JSON.stringify({ type: 'stream_event', event }), ctx)
  expect(stream({ type: 'message_start', message: { id: 'm1' } })).toEqual([])
  expect(stream({ type: 'content_block_start', index: 0, content_block: { type: 'thinking' } })).toEqual([
    { type: 'block_start', id: 'm1:0', block: 'thinking' },
  ])
  expect(stream({ type: 'content_block_start', index: 1, content_block: { type: 'text' } })).toEqual([
    { type: 'block_start', id: 'm1:1', block: 'text' },
  ])
  expect(stream({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'hel' } })).toEqual([
    { type: 'delta', id: 'm1:1', text: 'hel' },
  ])
  expect(stream({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{' } })).toEqual([])
  expect(stream({ type: 'message_delta', usage: { output_tokens: 12 } })).toEqual([{ type: 'usage', outputTokens: 12 }])
  expect(stream({ type: 'message_delta' })).toEqual([])
  expect(stream({ type: 'content_block_start', index: 2, content_block: { type: 'image' } })).toEqual([])
  expect(stream({ type: 'message_stop' })).toEqual([])
  const finished = (content: unknown) => parseLine(JSON.stringify({ type: 'assistant', message: { id: 'm1', content: [content] } }), ctx)
  expect(finished({ type: 'thinking', thinking: 'hm' })).toEqual([])
  expect(finished({ type: 'text', text: 'hello' })).toEqual([{ type: 'text', text: 'hello', id: 'm1:1' }])
})

test('a result carries the duration of the turn', () => {
  expect(parseLine(JSON.stringify({ type: 'result', subtype: 'success', total_cost_usd: 0.5, duration_ms: 1200 }))).toEqual([
    { type: 'end', ok: true, costUsd: 0.5, durationMs: 1200 },
  ])
  expect(parseLine(JSON.stringify({ type: 'result', subtype: 'error_x', is_error: true, duration_ms: 5, result: 'bad' }))).toEqual([
    { type: 'end', ok: false, costUsd: null, durationMs: 5, error: 'bad' },
  ])
})

test('the arguments turn on partial messages and the permission mode when asked', () => {
  const args = claudeArgs({ partialMessages: true, permissionMode: 'auto' })
  expect(args).toContain('--include-partial-messages')
  expect(args.join(' ')).toContain('--permission-mode auto')
})

const suggestions = [
  {
    type: 'addRules',
    rules: [{ toolName: 'Bash', ruleContent: 'ls:*' }, { toolName: 'Read' }, { ruleContent: 'x' }],
    behavior: 'allow',
    destination: 'localSettings',
  },
  { type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'rm:*' }], behavior: 'deny', destination: 'localSettings' },
  { type: 'addDirectories', directories: ['/extra', 4], destination: 'localSettings' },
  { type: 'setMode', mode: 'plan' },
]

test('an ask carries the reason and the suggested allow rules and folders, and leaves out what it lacks', () => {
  const line = JSON.stringify({
    type: 'control_request',
    request_id: 'r1',
    request: { subtype: 'can_use_tool', tool_name: 'Bash', input: {}, decision_reason: 'needs a person', permission_suggestions: suggestions },
  })
  expect(parseLine(line)).toEqual([
    { type: 'ask', id: 'r1', tool: 'Bash', input: {}, reason: 'needs a person', rules: ['Bash(ls:*)', 'Read'], directories: ['/extra'] },
  ])
  expect(suggestionsOf(undefined)).toEqual({ rules: [], directories: [] })
})

test('suggestions go back as session updates, and a refusal carries its message', () => {
  expect(sessionPermissions(['Bash(ls:*)', 'Read'], ['/extra'])).toEqual([
    { type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'ls:*' }, { toolName: 'Read' }], behavior: 'allow', destination: 'session' },
    { type: 'addDirectories', directories: ['/extra'], destination: 'session' },
  ])
  expect(sessionPermissions([], [])).toEqual([])
  const permissions = sessionPermissions(['Read'], [])
  expect(JSON.parse(answerLine('r1', true, {}, { always: true, permissions })).response.response.updatedPermissions).toEqual(permissions)
  expect(JSON.parse(answerLine('r1', true, {}, { permissions })).response.response.updatedPermissions).toBeUndefined()
  expect(JSON.parse(answerLine('r1', false, {}, { message: 'For "Q?": a' })).response.response).toEqual({ behavior: 'deny', message: 'For "Q?": a' })
})

test('added folders become one add-dir flag', () => {
  expect(claudeArgs({ addDirs: ['/a', '/b'] }).join(' ')).toContain('--add-dir /a /b')
  expect(claudeArgs({ addDirs: [] })).not.toContain('--add-dir')
})

test('an interrupt is a control request with the interrupt subtype and its own id', () => {
  const line = interruptLine('interrupt-1')
  expect(line.endsWith('\n')).toBe(true)
  expect(JSON.parse(line)).toEqual({ type: 'control_request', request_id: 'interrupt-1', request: { subtype: 'interrupt' } })
})

test('a list of background tasks is one event that carries the whole list', () => {
  expect(parseLine('{"type":"system","subtype":"background_tasks","tasks":[{"id":"a"},{"id":"b"}]}')).toEqual([
    { type: 'background', tasks: [{ id: 'a' }, { id: 'b' }] },
  ])
  expect(parseLine('{"type":"system","subtype":"background_tasks"}')).toEqual([{ type: 'background', tasks: [] }])
})

test('an assistant message gives the context in use: the sum of its four token counts', () => {
  const usage = { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 300, cache_creation_input_tokens: 4000 }
  const line = (extra: Record<string, unknown> = {}, counts: Record<string, number> = usage) =>
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'hi' }], usage: counts }, ...extra })
  expect(parseLine(line())).toEqual([
    { type: 'text', text: 'hi' },
    { type: 'context', tokens: 4330 },
  ])
  // A count that is missing adds nothing, and a message with no counts says nothing.
  expect(parseLine(line({}, { input_tokens: 5 }))).toEqual([
    { type: 'text', text: 'hi' },
    { type: 'context', tokens: 5 },
  ])
  expect(parseLine(line({}, {}))).toEqual([{ type: 'text', text: 'hi' }])
  // A call that a subagent made is not the conversation's own.
  expect(parseLine(line({ parent_tool_use_id: 'toolu_1' }))).toEqual([{ type: 'text', text: 'hi' }])
})

test('a result gives the context window of each model it lists', () => {
  const result = (modelUsage: unknown) => parseLine(JSON.stringify({ type: 'result', subtype: 'success', total_cost_usd: 0.1, modelUsage }))
  expect(result({ 'claude-sonnet-5-5[1m]': { contextWindow: 1000000 }, 'claude-opus-5-5': { contextWindow: 200000, costUSD: 1 } })).toEqual([
    { type: 'end', ok: true, costUsd: 0.1, windows: { 'claude-sonnet-5-5[1m]': 1000000, 'claude-opus-5-5': 200000 } },
  ])
  expect(result({ m: { contextWindow: 'big' } })).toEqual([{ type: 'end', ok: true, costUsd: 0.1 }])
  expect(result(undefined)).toEqual([{ type: 'end', ok: true, costUsd: 0.1 }])
  expect(
    parseLine(
      JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'x', modelUsage: { m: { contextWindow: 5 } } }),
    ),
  ).toEqual([{ type: 'end', ok: false, costUsd: null, windows: { m: 5 }, error: 'x' }])
})

test('the arguments carry the model, the effort and the advisor, before the resume', () => {
  const args = claudeArgs({ model: 'claude-sonnet-5-5[1m]', advisor: 'claude-opus-5-5', effort: 'xhigh', resume: 's1' })
  expect(args.slice(-8)).toEqual([
    '--model',
    'claude-sonnet-5-5[1m]',
    '--effort',
    'xhigh',
    '--settings',
    '{"advisorModel":"claude-opus-5-5"}',
    '--resume',
    's1',
  ])
  const plain = claudeArgs({})
  for (const flag of ['--model', '--effort', '--settings']) expect(plain).not.toContain(flag)
})

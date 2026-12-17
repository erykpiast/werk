import { expect, test } from 'bun:test'
import {
  askEvent,
  chatReplyFor,
  isInside,
  missingLaunchSettings,
  parseInputLine,
  parseScript,
  replyFor,
  SCRIPT_ENV,
  toolResultEvent,
} from './script.ts'

const script = parseScript(
  JSON.stringify({ roles: { builder: { replies: [[{ event: { n: 1 } }], [{ event: { n: 2 } }]], exit: 3 }, chat: { replies: [[{ crash: 1 }]] } } }),
)

test('a script keeps the replies of each role and defaults the exit code to 0', () => {
  expect(script.roles.builder?.exit).toBe(3)
  expect(script.roles.chat?.exit).toBe(0)
  expect(script.roles.builder?.replies).toHaveLength(2)
})

test('a run step is a step', () => {
  expect(parseScript('{"roles":{"a":{"replies":[[{"run":"true"}]]}}}').roles.a?.replies[0]).toEqual([{ run: 'true' }])
})

test('a script that is not a roles object or has a bad step is refused', () => {
  expect(() => parseScript('{}')).toThrow('roles')
  expect(() => parseScript('{"roles":{"a":{}}}')).toThrow('replies')
  expect(() => parseScript('{"roles":{"a":{"replies":["x"]}}}')).toThrow('not a list')
  expect(() => parseScript('{"roles":{"a":{"replies":[[{"nope":1}]]}}}')).toThrow('no event, edit, ask, await, crash, stderr, run or wait')
  expect(() => parseScript('{"roles":{"a":{"replies":[[null]]}}}')).toThrow('no event')
})

test('a launch with no script, no role, or neither names what is missing', () => {
  expect(missingLaunchSettings({ [SCRIPT_ENV]: 'x', WERK_ROLE: 'chat' }, 'WERK_ROLE')).toBeUndefined()
  expect(missingLaunchSettings({ WERK_ROLE: 'chat' }, 'WERK_ROLE')).toBe(`fake agent: cannot start, ${SCRIPT_ENV} is not set`)
  expect(missingLaunchSettings({ [SCRIPT_ENV]: 'x' }, 'WERK_ROLE')).toBe('fake agent: cannot start, WERK_ROLE is not set')
  expect(missingLaunchSettings({}, 'WERK_ROLE')).toContain(`${SCRIPT_ENV} and WERK_ROLE are not set`)
})

test('the first launch of a role plays its first reply and the second its second', () => {
  expect(replyFor(script, 'builder', 1)).toEqual({ reply: [{ event: { n: 1 } }], exit: 3 })
  expect(replyFor(script, 'builder', 2)).toEqual({ reply: [{ event: { n: 2 } }], exit: 3 })
})

test('a launch with no reply left says how many replies the role has', () => {
  expect(replyFor(script, 'builder', 3)).toEqual({ error: 'fake agent: role builder has 2 replies and launch 3 has none' })
  expect(chatReplyFor(script, 'chat', 2)).toEqual({ error: 'fake agent: role chat has 1 replies and message 2 has none' })
  expect(chatReplyFor(script, 'chat', 1)).toEqual({ reply: [{ crash: 1 }], exit: 0 })
})

test('a role the script lacks is named with the roles it has', () => {
  expect(replyFor(script, 'judge', 1)).toEqual({ error: 'fake agent: the script has no role judge; it has builder, chat' })
  expect('error' in replyFor({ roles: {} }, 'judge', 1)).toBe(true)
  expect((replyFor({ roles: {} }, 'judge', 1) as { error: string }).error).toContain('it has none')
})

test('an ask prints as a permission request and a settled ask as a tool result with its id', () => {
  expect(askEvent({ id: 'a1', tool: 'Bash', input: { command: 'ls' } })).toEqual({
    type: 'control_request',
    request_id: 'a1',
    request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'ls' }, tool_use_id: 'a1' },
  })
  expect(askEvent({ id: 'a2', tool: 'Read' }).request).toMatchObject({ input: {} })
  expect(toolResultEvent('a1', true)).toMatchObject({ message: { content: [{ tool_use_id: 'a1', is_error: true }] } })
  expect(toolResultEvent('a1', false)).toMatchObject({ message: { content: [{ tool_use_id: 'a1', is_error: false }] } })
})

test('an input line is read as a message, an answer to an ask, or something else', () => {
  expect(parseInputLine('{"type":"user","message":{"role":"user","content":[{"type":"text","text":"hi"},{"type":"text","text":"!"}]}}')).toEqual({
    kind: 'message',
    text: 'hi!',
  })
  expect(parseInputLine('{"type":"user","message":{"role":"user","content":"plain"}}')).toEqual({ kind: 'message', text: 'plain' })
  expect(parseInputLine('{"type":"user","message":{}}')).toEqual({ kind: 'message', text: '' })
  expect(parseInputLine('just words')).toEqual({ kind: 'message', text: 'just words' })
  expect(parseInputLine('   ')).toEqual({ kind: 'other' })
  expect(parseInputLine('{"type":"other"}')).toEqual({ kind: 'other' })
  const allow = '{"type":"control_response","response":{"subtype":"success","request_id":"a1","response":{"behavior":"allow"}}}'
  const deny = '{"type":"control_response","response":{"subtype":"success","request_id":"a1","response":{"behavior":"deny"}}}'
  expect(parseInputLine(allow)).toEqual({ kind: 'answer', id: 'a1', allow: true })
  expect(parseInputLine(deny)).toEqual({ kind: 'answer', id: 'a1', allow: false })
  expect(parseInputLine('{"type":"control_response"}')).toEqual({ kind: 'answer', id: '', allow: false })
})

test('a path is inside a folder only when it is the folder or under it', () => {
  expect(isInside('/a/b', '/a/b')).toBe(true)
  expect(isInside('/a/b', '/a/b/c/d')).toBe(true)
  expect(isInside('/a/b', '/a/bc')).toBe(false)
  expect(isInside('/a/b', '/a')).toBe(false)
  expect(isInside('/', '/x')).toBe(true)
})

test('an ask with a reason and suggestions prints them, and an answer line keeps its message and permissions', () => {
  const event = askEvent({ id: 'a1', tool: 'Bash', reason: 'why', suggestions: [{ type: 'addRules' }] })
  expect(event.request).toMatchObject({ decision_reason: 'why', permission_suggestions: [{ type: 'addRules' }] })
  expect(toolResultEvent('a1', true, 'For "Q?": x')).toMatchObject({ message: { content: [{ content: 'For "Q?": x', is_error: true }] } })
  const line = JSON.stringify({
    type: 'control_response',
    response: { request_id: 'a1', response: { behavior: 'deny', message: 'm', updatedPermissions: [1] } },
  })
  expect(parseInputLine(line)).toEqual({ kind: 'answer', id: 'a1', allow: false, message: 'm', permissions: [1] })
})

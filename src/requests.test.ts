// #chat-approval: each kind of wait, its card and its reply. A wrong entry would show the person
// the wrong thing or grant something they did not, both quietly, so this is pure code under
// the 90% gate. The request shapes are the CLI's own, captured from a real child.
import { describe, expect, test } from 'bun:test'
import { personRequest } from './requests.ts'

const bash = { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'touch x' }, tool_use_id: 'u1' }
const suggestions = [{ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'touch x' }], behavior: 'allow' }]
const buttons = (r: ReturnType<typeof personRequest>) => r.card.buttons.map((b) => `${b.answer}:${b.text}`)

describe('a permission question', () => {
  test('names the tool and the call, and offers allow and deny', () => {
    const r = personRequest({ ...bash, decision_reason_type: 'rule' })
    expect([r.tool, r.label, r.reason, r.toolUseId, r.agentId]).toEqual(['Bash', 'touch x', 'rule', 'u1', undefined])
    expect(r.card).toMatchObject({ subject: 'Bash', says: 'wants to run.', detail: 'touch x' })
    expect(buttons(r)).toEqual(['allow:Allow once', 'deny:Deny'])
  })

  test('offers "always" only with a rule the CLI suggested', () => {
    const r = personRequest({ ...bash, permission_suggestions: suggestions })
    expect(buttons(r)).toEqual(['allow:Allow once', 'always:Always allow', 'deny:Deny'])
    expect(r.card.buttons[1].code).toBe('Bash(touch x)')
  })

  test('carries the id of the subagent that asks', () => {
    expect(personRequest({ ...bash, agent_id: 'a12070296f1fd3134' }).agentId).toBe('a12070296f1fd3134')
  })

  test('an allow sends the input back unchanged, a deny ends only the call', () => {
    const r = personRequest(bash)
    expect(r.reply({ decision: 'allow' }, [])).toEqual({ response: { behavior: 'allow', updatedInput: { command: 'touch x' } } })
    expect(r.reply({ decision: 'deny' }, [])).toEqual({
      response: { behavior: 'deny', message: expect.stringContaining('denied'), interrupt: false },
    })
  })

  test('an "always" passes the rules along', () => {
    const update = { type: 'addRules' as const, destination: 'session' as const }
    expect(personRequest(bash).reply({ decision: 'always' }, [update])).toMatchObject({ response: { updatedPermissions: [update] } })
  })
})

describe('a question of the agent', () => {
  const questions = [{ question: 'Which?', options: [{ label: 'A' }, { label: 'B' }] }]
  const ask = personRequest({ subtype: 'can_use_tool', tool_name: 'AskUserQuestion', input: { questions } })

  test('is a form with decline and submit', () => {
    expect(ask.card.questions).toEqual(questions)
    expect(buttons(ask)).toEqual(['deny:Decline', 'deny:Submit answer'])
    expect(ask.card.buttons[1].answers).toBe(true)
  })

  test('the picked answer travels as the message of a refusal', () => {
    expect(ask.reply({ decision: 'deny', message: 'For "Which?": A' }, [])).toMatchObject({ response: { message: 'For "Which?": A' } })
  })
})

describe('an input request of an MCP server', () => {
  const form = (properties: object) =>
    personRequest({
      subtype: 'elicitation',
      mcp_server_name: 'probe',
      message: 'Which colour?',
      mode: 'form',
      requested_schema: { properties },
    })

  test('shows the server, the message and one question for each field', () => {
    const r = form({ colour: { type: 'string', enum: ['red', 'blue'] }, note: { type: 'string', title: 'Note', description: 'why' } })
    expect([r.tool, r.label]).toEqual(['mcp:probe', 'Which colour?'])
    expect(r.card).toMatchObject({ subject: 'probe', says: 'asks for input.', detail: 'Which colour?' })
    expect(r.card.questions).toEqual([
      { question: 'colour', options: [{ label: 'red' }, { label: 'blue' }] },
      { question: 'Note — why', options: [] },
    ])
    expect(buttons(r)).toEqual(['deny:Decline', 'allow:Send answer'])
  })

  test('sends each value in the type of its field, and leaves an empty field out', () => {
    const r = form({
      n: { type: 'integer' },
      ok: { type: 'boolean' },
      s: { type: 'string' },
      empty: { type: 'number' },
      odd: { type: 'number' },
    })
    expect(r.reply({ decision: 'allow', picks: [['4'], ['Yes'], ['hi'], [], ['four']] }, [])).toEqual({
      response: { action: 'accept', content: { n: 4, ok: true, s: 'hi', odd: 'four' } },
    })
  })

  test('a deny declines', () => {
    expect(form({}).reply({ decision: 'deny' }, [])).toEqual({ response: { action: 'decline' } })
  })

  test('a form with no field can be accepted', () => {
    const r = personRequest({ subtype: 'elicitation', message: 'Go on?' })
    expect(buttons(r)).toEqual(['deny:Decline', 'allow:Accept'])
    expect(r.reply({ decision: 'allow' }, [])).toEqual({ response: { action: 'accept' } })
  })

  test('a page to open shows its address and is confirmed with Done', () => {
    const r = personRequest({ subtype: 'elicitation', mcp_server_name: 's', message: 'Sign in', mode: 'url', url: 'https://example.com/a' })
    expect(r.card.detail).toBe('Sign in\nhttps://example.com/a')
    expect(buttons(r)).toEqual(['deny:Decline', 'allow:Done'])
    expect(r.reply({ decision: 'allow' }, [])).toEqual({ response: { action: 'accept' } })
  })

  test('a field the form cannot fill leaves only decline, and an allow still declines', () => {
    const r = form({ list: { type: 'array' } })
    expect(buttons(r)).toEqual(['deny:Decline'])
    expect(r.card.detail).toContain('cannot fill this form')
    expect(r.reply({ decision: 'allow' }, [])).toEqual({ response: { action: 'decline' } })
  })
})

describe('a request werk does not know', () => {
  test('still reaches the person, whole, and can only be refused', () => {
    const r = personRequest({ subtype: 'new_thing', note: 'hello' })
    expect(r.card.says).toContain('"new_thing"')
    expect(r.card.detail).toContain('hello')
    expect(buttons(r)).toEqual(['deny:Refuse'])
    for (const decision of ['allow', 'always', 'deny'] as const) expect(r.reply({ decision }, [])).toEqual({ error: expect.any(String) })
  })

  test('a name from the object prototype is not a kind', () => {
    expect(buttons(personRequest({ subtype: 'constructor' }))).toEqual(['deny:Refuse'])
  })
})

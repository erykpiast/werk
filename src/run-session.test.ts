import { describe, expect, test } from 'bun:test'
import { finalOf, modelOf, overseerVerdict, parseTranscript } from './run-session.ts'

const line = (o: unknown) => JSON.stringify(o)
const init = line({ type: 'system', subtype: 'init', model: 'claude-test' })
const use = (id: string, name: string, input: unknown) =>
  line({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } })
const failed = (id: string) => line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true }] } })
const result = (text: string) => line({ type: 'result', result: text })

describe('the parts of a transcript', () => {
  test('the model is the first one that a line names', () => {
    expect(modelOf(init)).toBe('claude-test')
    expect(modelOf('{"model":"<synthetic>"}')).toBeUndefined()
    expect(modelOf(`{"model":"inherit"}${init}`)).toBe('claude-test')
    expect(modelOf('{"model":"inherit"}')).toBeUndefined()
    expect(modelOf('{"model":"other-1"}')).toBe('other-1')
  })

  test('the final reply is from the last result line', () => {
    expect(finalOf([result('one'), result('two')])).toBe('two')
    expect(finalOf([init])).toBeUndefined()
    expect(finalOf(['{"type":"result" broken'])).toBeUndefined()
    expect(finalOf([line({ type: 'result', result: 3 })])).toBeUndefined()
  })

  test('a writer wrote the tickets of its edits that got no error, in number order', () => {
    const raw = [
      init,
      use('a', 'Write', { file_path: '/x/.werk/tickets/v0/10.md' }),
      use('b', 'Edit', { file_path: '/x/.werk/tickets/v0/2.md' }),
      use('c', 'Edit', { file_path: '/x/.werk/tickets/v0/3.md' }),
      use('d', 'Bash', { command: "python3 - <<E\np='04.md'\nE" }),
      use('e', 'Read', { file_path: '/x/.werk/tickets/v0/5.md' }),
      use('f', 'Write', { file_path: '/x/.werk/tickets/other/6.md' }),
      failed('c'),
      'not json',
    ].join('\n')
    expect(parseTranscript(raw, { run: 'v0' }).wrote).toEqual(['v0/2', 'v0/04', 'v0/10'])
  })

  test('the log keeps the last lines and says how many it leaves out', () => {
    const raw = [init, ...[1, 2, 3].map((n) => use(`t${n}`, 'Bash', { command: `echo ${n}` })), line({ type: 'keep_alive' })].join('\n')
    const all = parseTranscript(raw, { run: 'v0' })
    const some = parseTranscript(raw, { run: 'v0', keep: 2 })
    expect(some.log).toEqual(all.log.slice(-2))
    expect(some.cut).toBe(all.log.length - 2)
    expect(all.cut).toBe(0)
  })

  test('a reply that holds an object is read as one', () => {
    const t = parseTranscript([init, result('Here: {"allow":true}')].join('\n'), { run: 'v0' })
    expect(t).toMatchObject({ model: 'claude-test', final: 'Here: {"allow":true}', json: { allow: true } })
    expect(t.findings).toBeUndefined()
    expect(parseTranscript(result('no object'), { run: 'v0' }).json).toBeUndefined()
  })

  test('the findings of a review are the list in its reply, each with a text', () => {
    const list = [{ severity: 'high', ticket: '02', impact: 'breaks' }, { finding: 'f' }, { problem: 'p' }, { text: 't' }, { other: 1 }]
    const t = parseTranscript(result(`Findings ${JSON.stringify(list)}`), { run: 'v0', findings: true })
    expect(t.findings!.map((f) => f.text)).toEqual(['breaks', 'f', 'p', 't', '{"other":1}'])
    expect(t.findings![0]).toMatchObject({ severity: 'high', ticket: '02' })
    expect(parseTranscript(result('[1, 2]'), { run: 'v0', findings: true }).findings).toBeUndefined()
    expect(parseTranscript(result('none'), { run: 'v0', findings: true }).findings).toBeUndefined()
  })
})

describe('the verdict of an overseer call', () => {
  test('the file name says which check it was', () => {
    expect(overseerVerdict('a/ask-1.jsonl', '{"allow":true}')).toEqual({ check: 'permission', verdict: 'allowed', reason: '' })
    expect(overseerVerdict('a/ask-2.jsonl', '{"allow":false,"comment":"no"}')).toMatchObject({ verdict: 'denied', reason: 'no' })
    expect(overseerVerdict('a/check-1.jsonl', '{"looping":true,"reason":"same edit"}')).toEqual({
      check: 'progress',
      verdict: 'looping',
      reason: 'same edit',
    })
    expect(overseerVerdict('check-2.jsonl', '{"looping":false}').verdict).toBe('moving')
  })

  test('a call with no reply has no verdict', () => {
    expect(overseerVerdict('ask-1.jsonl', undefined)).toEqual({ check: 'permission', verdict: 'no verdict', reason: '' })
  })
})

import { expect, test } from 'bun:test'
import { addAllowed, answerMessage, askLogLine, type OpenAsk, parseAllowFile } from './ask.ts'

const ask: OpenAsk = { id: 'q1', conversation: 'chat', tool: 'Bash', input: { command: 'ls' }, reason: 'not on the list', rules: [], directories: [] }

test('two picks of one question make one line, and each question makes its own', () => {
  expect(answerMessage([{ question: 'Which colour?', picks: ['Red', 'Blue'] }])).toBe('For "Which colour?": Red, Blue')
  expect(
    answerMessage([
      { question: 'A?', picks: ['x'] },
      { question: 'B?', picks: [], text: ' free words ' },
      { question: 'C?', picks: ['y'], text: '  ' },
    ]),
  ).toBe('For "A?": x\nFor "B?": free words\nFor "C?": y')
})

test('a missing, broken or misshapen allow file counts as no choices', () => {
  expect(parseAllowFile(undefined)).toEqual({})
  expect(parseAllowFile('{not json')).toEqual({})
  expect(parseAllowFile('[1]')).toEqual({})
  expect(parseAllowFile('null')).toEqual({})
  expect(parseAllowFile('{"chat":{"rules":["Read",4],"directories":"x"},"bad":3}')).toEqual({ chat: { rules: ['Read'], directories: [] } })
})

test('rules and folders join the entry of their own conversation, each once', () => {
  const first = addAllowed({}, 'chat', ['Bash(ls:*)'], ['/a'])
  const second = addAllowed(addAllowed(first, 'chat', ['Bash(ls:*)', 'Read'], ['/a']), 'other', ['Edit'], [])
  expect(second).toEqual({ chat: { rules: ['Bash(ls:*)', 'Read'], directories: ['/a'] }, other: { rules: ['Edit'], directories: [] } })
})

test('an ask log line is one JSON line with the decision and the added rules', () => {
  const text = askLogLine(ask, 'always', '2026-01-01T00:00:00.000Z', { rules: ['Bash(ls:*)'], directories: [] })
  expect(text.endsWith('\n')).toBe(true)
  expect(JSON.parse(text)).toEqual({
    at: '2026-01-01T00:00:00.000Z',
    tool: 'Bash',
    call: { command: 'ls' },
    reason: 'not on the list',
    decision: 'always',
    rules: ['Bash(ls:*)'],
    directories: [],
  })
  expect(JSON.parse(askLogLine({ ...ask, reason: undefined }, 'deny', 'x')).reason).toBeNull()
})

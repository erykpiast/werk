import { expect, test } from 'bun:test'
import { callSeconds, LINE_LIMIT, mainInput, parseCallText, runLine, type ToolCall } from './chat-tools.ts'

const call = (name: string, input: unknown, extra: Partial<ToolCall> = {}): ToolCall => ({ id: name, name, input, ...extra })

test('the main input is the first non-empty of command, file path, path, pattern, address, query and description', () => {
  expect(mainInput({ command: 'ls', file_path: '/a' })).toBe('ls')
  expect(mainInput({ command: '  ', file_path: '/a' })).toBe('/a')
  expect(mainInput({ path: '/p', pattern: 'x' })).toBe('/p')
  expect(mainInput({ pattern: 'x', url: 'u' })).toBe('x')
  expect(mainInput({ url: 'https://a.test', query: 'q' })).toBe('https://a.test')
  expect(mainInput({ query: 'q', description: 'd' })).toBe('q')
  expect(mainInput({ description: 'look at it' })).toBe('look at it')
})

test('only the first non-empty line of the input shows, cut to about 80 characters', () => {
  expect(mainInput({ command: '\n  first\nsecond' })).toBe('first')
  const long = 'x'.repeat(200)
  const cut = mainInput({ command: long })
  expect(cut.length).toBe(LINE_LIMIT)
  expect(cut.endsWith('…')).toBe(true)
  expect(mainInput({ command: 'y'.repeat(LINE_LIMIT) })).toBe('y'.repeat(LINE_LIMIT))
})

test('an input with none of the fields, or that is not an object, gives no main input', () => {
  expect(mainInput({ other: 'x' })).toBe('')
  expect(mainInput({ command: 5 })).toBe('')
  expect(mainInput(null)).toBe('')
  expect(mainInput('text')).toBe('')
})

test('a run line names the latest call and counts the calls', () => {
  expect(runLine([call('Read', { file_path: 'src/a.ts' })])).toEqual({ call: 'Read src/a.ts', count: '1 call' })
  expect(runLine([call('Read', { file_path: 'a' }), call('Bash', { command: 'werk show retry' })])).toEqual({
    call: 'Bash werk show retry',
    count: '2 calls',
  })
  expect(runLine([call('Read', {}), call('Glob', {}), call('Task', {})])).toEqual({ call: 'Task', count: '3 calls' })
  expect(runLine([])).toEqual({ call: '', count: '0 calls' })
})

test('the seconds of a call count up while it runs and stop when it ends', () => {
  expect(callSeconds(call('Bash', {}), 5000)).toBeNull()
  expect(callSeconds(call('Bash', {}, { startedAt: 1000 }), 4900)).toBe(3)
  expect(callSeconds(call('Bash', {}, { startedAt: 1000, endedAt: 3500 }), 99_000)).toBe(2)
  expect(callSeconds(call('Bash', {}, { startedAt: 5000 }), 1000)).toBe(0)
})

test('a stored call line splits into its tool and its input', () => {
  expect(parseCallText('Bash {"command":"ls"}')).toEqual({ name: 'Bash', input: { command: 'ls' } })
  expect(parseCallText('Task')).toEqual({ name: 'Task', input: {} })
  expect(parseCallText('Bash not json')).toEqual({ name: 'Bash', input: 'not json' })
})

import { describe, expect, test } from 'bun:test'
import {
  CAUSE_LABEL,
  errorLine,
  finalFollowUps,
  groupLines,
  groupReds,
  normalLine,
  OUTPUT_TAIL,
  parseSort,
  sortedGroups,
  sortPrompt,
} from './final-sort-text.ts'
import type { RedGroup, SortStep } from './final-sort-text.ts'
import type { GraphNode } from './types.ts'

const BUN_RED = (name: string, error: string) => `bun test v1.4.2

e2e/held/${name}.test.ts:
12 |   const r = await client.request('/board')
             ^
${error}
      at <anonymous> (/private/tmp/werk-heldout-wt-abc/e2e/held/${name}.test.ts:12:20)
(fail) ${name} [3.21ms]

 0 pass
 1 fail
 1 expect() calls
Ran 1 tests across 1 files. [45.00ms]
`

const step = (id: string, output: string, ticket = 'r/01'): SortStep => ({
  id,
  ticket,
  name: `${id} step ${id}`,
  text: `Given ${id}`,
  output,
})

describe('the error line of an output', () => {
  test('is the error, past the runner summary, the failed test name and the stack frame', () => {
    expect(errorLine(BUN_RED('blocked', 'TypeError: request is not a function'))).toBe('TypeError: request is not a function')
  })

  test('is the same for two steps that fail the same way with different names and paths', () => {
    expect(errorLine(BUN_RED('a', 'error: unknown card x1'))).toBe(errorLine(BUN_RED('b', 'error: unknown card x1')))
  })

  test('falls back to the last line that is not a summary when no line names an error', () => {
    expect(errorLine('booting\nthe page stayed white\n\n 1 fail\n')).toBe('the page stayed white')
  })

  test('says so for an empty output', () => {
    expect(errorLine('')).toBe('(no output)')
    expect(errorLine('\n 0 pass\n 1 fail\n')).toBe('(no output)')
  })

  test('skips playwright summary lines', () => {
    const out = `Running 1 test using 1 worker
  1) [chromium] › held/x.spec.ts:3:1 › shows a notice
    Error: expect(locator).toBeVisible() failed
  1 failed
  [chromium] › held/x.spec.ts:3:1 › shows a notice
To open last HTML report run:
  npx playwright show-report`
    expect(errorLine(out)).toBe('Error: expect(locator).toBeVisible() failed')
  })
})

describe('a normal line', () => {
  test('drops colour codes, durations, temp paths and line numbers', () => {
    expect(normalLine('\u001b[31merror\u001b[0m in /tmp/werk-x/a.ts:3:4 after 120ms [5.00ms]')).toBe('error in <tmp> after')
    expect(normalLine('/var/folders/ab/T/x.ts failed in 2.5 s')).toBe('<tmp> failed in')
  })

  test('keeps words that only look like a duration', () => {
    expect(normalLine('3 steps and 2 tests')).toBe('3 steps and 2 tests')
  })
})

describe('the groups', () => {
  test('put the steps that end in the same error together, in the order the first of each was red', () => {
    const g = groupReds([
      step('01.1', BUN_RED('s1', 'TypeError: request is not a function')),
      step('03.1', BUN_RED('s3', 'error: unknown card')),
      step('02.1', BUN_RED('s2', 'TypeError: request is not a function')),
    ])
    expect(g.map((x) => [x.error, x.steps.map((s) => s.id)])).toEqual([
      ['TypeError: request is not a function', ['01.1', '02.1']],
      ['error: unknown card', ['03.1']],
    ])
  })

  test('are none for no red step', () => {
    expect(groupReds([])).toEqual([])
  })
})

describe('the sort prompt', () => {
  const cards = [{ id: 'kid', title: 'A removed card shows a notice', why: 'w', body: 'b' } as GraphNode]

  test('names the error, the four causes, every step, the first step output and its cards', () => {
    const p = sortPrompt({ error: 'unknown card', steps: [step('01.1', 'OUT-ONE'), step('02.1', 'OUT-TWO')], cards })
    expect(p).toContain('unknown card')
    for (const c of ['"product"', '"test"', '"step"', '"environment"']) expect(p).toContain(c)
    expect(p).toContain('### 01.1 step 01.1')
    expect(p).toContain('### 02.1 step 02.1')
    expect(p).toContain('OUT-ONE')
    expect(p).not.toContain('OUT-TWO')
    expect(p).toContain('#kid — A removed card shows a notice')
    expect(p).toContain('Do not change a file')
  })

  test('keeps only the end of a long output, where the error is', () => {
    const long = `${'x'.repeat(OUTPUT_TAIL)}THE-END`
    const p = sortPrompt({ error: 'e', steps: [step('01.1', `HEAD${long}`)], cards: [] })
    expect(p).toContain('THE-END')
    expect(p).not.toContain('HEAD')
    expect(p).toContain('(none given)')
  })

  test('says when the step printed nothing', () => {
    expect(sortPrompt({ error: 'e', steps: [step('01.1', '')], cards: [] })).toContain('(nothing)')
  })
})

describe('the answer', () => {
  test('gives the cause and its evidence', () => {
    expect(parseSort('Here: {"cause": "test", "why": "the test calls the client without an option"}')).toEqual({
      cause: 'test',
      why: 'the test calls the client without an option',
    })
  })

  test('with no why keeps the cause', () => {
    expect(parseSort('{"cause": "environment"}')).toEqual({ cause: 'environment', why: '' })
  })

  test('that cannot be read names no cause', () => {
    for (const t of ['no json here', '{"cause": "code"}', '[]', '{"why": "x"}'])
      expect(parseSort(t)).toEqual({ why: 'the sort session gave no cause that could be read' })
  })
})

describe('the digest lines', () => {
  const groups: RedGroup[] = [
    { error: 'boom', steps: ['09.1 x'], why: 'the sort session failed: timeout' },
    { error: 'request is not a function', steps: ['01.1 a', '02.1 b'], cause: 'test', why: 'the test calls the client wrongly' },
    { error: 'port in use', steps: ['05.1 e'], cause: 'environment', why: '' },
    { error: 'unknown card', steps: ['03.1 c'], cause: 'product', why: 'the command rejects a removed card' },
    { error: 'no notice', steps: ['04.1 d', '04.2 d2'], cause: 'product', why: 'w' },
  ]

  test('list product defects first, then by cause, then the groups with no cause, larger groups first', () => {
    expect(sortedGroups(groups).map((g) => g.error)).toEqual([
      'no notice',
      'unknown card',
      'request is not a function',
      'port in use',
      'boom',
    ])
  })

  test('show each group with its cause, its error, its why and its steps', () => {
    const text = groupLines(groups).join('\n')
    expect(text).toContain('The red steps share 5 errors:')
    expect(text).toContain(`- ${CAUSE_LABEL.test}, 2 steps: "request is not a function" — the test calls the client wrongly`)
    expect(text).toContain('  - red: 01.1 a\n  - red: 02.1 b')
    expect(text).toContain(`- ${CAUSE_LABEL.environment}, 1 step: "port in use"\n`)
    expect(text).toContain('- no cause named, 1 step: "boom" — the sort session failed: timeout')
    expect(text.indexOf('unknown card')).toBeLessThan(text.indexOf('request is not a function'))
  })

  test('say one error in the singular', () => {
    expect(groupLines([groups[3]])[0]).toBe('The red steps share 1 error:')
  })

  test('are none with no group', () => {
    expect(groupLines([])).toEqual([])
  })
})

test('an answer in a fence is read', () => {
  expect(parseSort('```json\n{"cause": "step", "why": "no card says it"}\n```')).toEqual({ cause: 'step', why: 'no card says it' })
})

describe('finalFollowUps (#val-heldout-final-followup)', () => {
  const red = [
    { id: '01.1', ticket: 'v0/01', name: '01.1 rename' },
    { id: '01.2', ticket: 'v0/01', name: '01.2 move' },
    { id: '02.1', ticket: 'v0/02', name: '02.1 delete' },
    { id: '03.1', ticket: 'v0/03', name: '03.1 open' },
  ]
  const group = (steps: string[], cause?: RedGroup['cause']): RedGroup => ({ error: 'e', steps, ...(cause ? { cause } : {}), why: '' })

  test('a product group files one follow-up under the ticket that owns most of its steps', () => {
    expect(finalFollowUps([group(['02.1 delete', '01.1 rename', '01.2 move'], 'product')], red, new Set())).toEqual([
      { source: 'v0/01', steps: ['02.1', '01.1', '01.2'] },
    ])
  })

  test('a group of another cause, or with no cause named, files nothing', () => {
    const groups = [
      group(['01.1 rename'], 'test'),
      group(['01.2 move'], 'step'),
      group(['02.1 delete'], 'environment'),
      group(['03.1 open']),
    ]
    expect(finalFollowUps(groups, red, new Set())).toEqual([])
  })

  test('a step that already had a follow-up in this run files nothing again', () => {
    expect(finalFollowUps([group(['01.1 rename', '02.1 delete'], 'product')], red, new Set(['01.1']))).toEqual([
      { source: 'v0/02', steps: ['02.1'] },
    ])
    expect(finalFollowUps([group(['01.1 rename'], 'product')], red, new Set(['01.1']))).toEqual([])
  })

  test('a tie on the most steps goes to the ticket of the first step', () => {
    expect(finalFollowUps([group(['02.1 delete', '01.1 rename'], 'product')], red, new Set())).toEqual([
      { source: 'v0/02', steps: ['02.1', '01.1'] },
    ])
  })

  test('a group step that names no red step is left out', () => {
    expect(finalFollowUps([group(['09.9 gone', '03.1 open'], 'product')], red, new Set())).toEqual([{ source: 'v0/03', steps: ['03.1'] }])
  })
})

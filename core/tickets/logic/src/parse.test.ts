import { describe, expect, test } from 'bun:test'
import { acceptanceCriteria, parseList, parseNumbers, parseTicket, ticketFields, ticketNumber, whatToBuild } from './parse.ts'

const GOOD = `title: A title
cites: a, b
blocked_by: 2
stories: 4, 7
touches: map view

## What to build

Text.

## Acceptance criteria

- [ ] One.

## Checks

- \`make test\`
`

describe('parseTicket', () => {
  test('reads a whole ticket with no problem', () => {
    const parsed = parseTicket(GOOD)
    expect(parsed.problems).toEqual([])
    expect(parsed.header).toEqual({ title: 'A title', cites: 'a, b', blocked_by: '2', stories: '4, 7', touches: 'map view' })
    expect(parsed.sections.Checks).toEqual(['', '- `make test`', ''])
    expect(parsed.regions.find((region) => region.text === 'Text.')?.field).toBe('What to build')
  })
  test('names a missing Checks heading', () => {
    const parsed = parseTicket(GOOD.replace('## Checks', '## Other'))
    expect(parsed.problems).toEqual([{ field: 'Checks', message: 'the heading "## Checks" is missing' }])
  })
  test('names a missing and a misplaced header line', () => {
    const parsed = parseTicket(GOOD.replace('cites: a, b\n', '').replace('touches: map view', 'touches: x\ntitle: again'))
    expect(parsed.problems.map((problem) => problem.field)).toEqual(['cites'])
    const swapped = parseTicket('cites: a\ntitle: t\nblocked_by:\nstories:\ntouches: x\n')
    expect(swapped.problems).toEqual([
      { field: 'cites', message: 'the header line "cites:" is out of order' },
      { field: 'What to build', message: 'the heading "## What to build" is missing' },
      { field: 'Acceptance criteria', message: 'the heading "## Acceptance criteria" is missing' },
      { field: 'Checks', message: 'the heading "## Checks" is missing' },
    ])
  })
  test('names sections out of order', () => {
    const parsed = parseTicket(GOOD.replace('## What to build', '## Z').replace('## Checks', '## What to build'))
    expect(parsed.problems.some((problem) => problem.message.includes('out of order'))).toBe(true)
  })
  test('puts a stray header line under the header field', () => {
    expect(parseTicket('stray\ntitle: t').regions[0]).toEqual({ field: 'header', text: 'stray' })
  })
})

test('parseNumbers', () => {
  expect(parseNumbers('')).toEqual([])
  expect(parseNumbers('1, 22')).toEqual([1, 22])
  expect(parseNumbers('1, x')).toBeUndefined()
  expect(parseNumbers('1,,2')).toBeUndefined()
})

test('parseList drops empty items', () => {
  expect(parseList(' a , ,b')).toEqual(['a', 'b'])
})

test('ticketNumber is the leading digits', () => {
  expect(ticketNumber('02-reopen.md')).toBe(2)
  expect(ticketNumber('12')).toBe(12)
  expect(ticketNumber('reopen.md')).toBeUndefined()
})

test('the fields a place records come from the header lines', () => {
  const text = 'title: A title\ncites: a, b\nblocked_by: 1, 2\nstories: 3\ntouches: map view, board\n\n## What to build\n'
  expect(ticketFields(text)).toEqual({ title: 'A title', cites: ['a', 'b'], blockedBy: [1, 2], touches: ['map view', 'board'] })
})

test('the what to build text and each criterion are read from their sections', () => {
  const text =
    'title: T\ncites:\nblocked_by:\nstories:\ntouches:\n\n## What to build\n\nBuild it.\nSecond line.\n\n## Acceptance criteria\n\n- [ ] One works.\n- [x] Two works.\n- Three works.\n\n## Checks\n\n- `make test`\n'
  expect(whatToBuild(text)).toBe('Build it.\nSecond line.')
  expect(acceptanceCriteria(text)).toEqual(['One works.', 'Two works.', 'Three works.'])
  expect(whatToBuild('title: T')).toBe('')
  expect(acceptanceCriteria('title: T')).toEqual([])
})

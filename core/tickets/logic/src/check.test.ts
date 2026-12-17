import { describe, expect, test } from 'bun:test'
import { checkOwnTicket, checkTickets, formatFailure, inputProblem } from './check.ts'

function text(over: { cites?: string; blocked_by?: string; stories?: string } = {}): string {
  const { cites = 'a', blocked_by = '', stories = '1' } = over
  return `title: T\ncites: ${cites}\nblocked_by: ${blocked_by}\nstories: ${stories}\ntouches: map view\n\n## What to build\n\nText.\n\n## Acceptance criteria\n\n- [ ] One.\n\n## Checks\n\n- \`make test\`\n`
}

describe('checkTickets', () => {
  test('without a spec the stories check is skipped and the pass line says so', () => {
    const result = checkTickets({ files: [{ name: '01-a.md', text: text() }], cards: ['a'] })
    expect(result).toMatchObject({ status: 'pass', skipped: ['stories-delivered'], passing: ['01-a.md'] })
    expect(result.lines).toEqual(['ticket check: 1 tickets pass, stories check skipped: no spec'])
  })
  test('with a spec an undelivered story fails', () => {
    const result = checkTickets({ files: [{ name: '01-a.md', text: text() }], spec: [1, 2] })
    expect(result.status).toBe('fail')
    expect(result.lines).toEqual(['ticket set: stories-delivered: stories: no ticket delivers story 2', 'ticket check: 1 failures, 1 tickets pass'])
  })
  test('a card no passing ticket cites is named, and no ticket is', () => {
    const bad = text().replace('## Checks', '## Nope')
    const result = checkTickets({
      files: [
        { name: '01-a.md', text: text() },
        { name: '02-b.md', text: bad.replace('cites: a', 'cites: b') },
      ],
      cards: ['a', 'b'],
    })
    expect(result.status).toBe('fail')
    if (result.status === 'broken') throw new Error('broken')
    expect(result.failures.map((failure) => failure.file)).toEqual(['02-b.md', 'ticket set'])
    expect(result.failures[1]).toMatchObject({ message: 'no ticket cites: b', blocks: [] })
  })
  test('an archived file is skipped but still satisfies a blocker', () => {
    const result = checkTickets({
      files: [
        { name: '01-old.md', text: 'garbage', archived: true },
        { name: '02-a.md', text: text({ blocked_by: '1' }) },
      ],
    })
    expect(result.status).toBe('pass')
  })
  test('a blocker that failed its own checks is not a ticket of the set', () => {
    const result = checkTickets({
      files: [
        { name: '01-a.md', text: 'garbage' },
        { name: '02-b.md', text: text({ blocked_by: '1' }) },
      ],
    })
    expect(result.status).toBe('fail')
    expect(result.lines.some((line) => line.includes('02-b.md is blocked by 1'))).toBe(true)
  })
  test('two files with one number both fail and neither counts as a blocker', () => {
    const result = checkTickets({
      files: [
        { name: '01-a.md', text: text() },
        { name: '01-b.md', text: text() },
        { name: '02-c.md', text: text({ blocked_by: '1' }) },
      ],
    })
    if (result.status === 'broken') throw new Error('broken')
    expect(result.failures.filter((failure) => failure.check === 'number').map((failure) => failure.file)).toEqual(['01-a.md', '01-b.md'])
    expect(result.passing).toEqual(['02-c.md'])
    expect(result.failures.some((failure) => failure.check === 'blocked-by')).toBe(true)
  })
  test('a self-blocking ticket is a cycle of one', () => {
    const result = checkTickets({ files: [{ name: '03-a.md', text: text({ blocked_by: '3' }) }], spec: [1] })
    expect(result.lines[0]).toBe('ticket set: blocked-by: blocked_by: cycle of 1: 03-a.md')
  })
  test('a file with no number fails nothing on its number, and cannot be a blocker', () => {
    const result = checkTickets({ files: [{ name: 'a.md', text: text() }] })
    expect(result.status).toBe('pass')
    expect(result.lines).toEqual(['ticket check: 0 tickets pass, stories check skipped: no spec'])
  })
  test('a bad call is broken, not a pass', () => {
    const result = checkTickets({ files: [{ name: '', text: '' }] })
    expect(result).toEqual({
      status: 'broken',
      problem: 'a ticket file has no name',
      lines: ['ticket check: could not run: a ticket file has no name'],
    })
  })
})

describe('inputProblem', () => {
  test('names each unfit input', () => {
    const file = { name: '01.md', text: 'x' }
    expect(inputProblem({ files: 3 as never })).toBe('the ticket files are not a list')
    expect(inputProblem({ files: [{ name: 'a', text: 1 as never }] })).toBe('the ticket file a has no text')
    expect(inputProblem({ files: [file, file] })).toBe('the ticket file 01.md is given twice')
    expect(inputProblem({ files: [], cards: [''] })).toBe('the card list holds something that is not a card id')
    expect(inputProblem({ files: [], spec: [1.5] })).toBe('the spec stories are not whole numbers')
    expect(inputProblem({ files: [file], cards: ['a'], spec: [1] })).toBeUndefined()
  })
})

test('formatFailure', () => {
  expect(formatFailure({ file: 'f', check: 'c', field: 'x', message: 'm', blocks: [] })).toBe('f: c: x: m')
})

describe('checkOwnTicket', () => {
  test('runs the own checks only, so a missing blocker is no failure of one file', () => {
    expect(checkOwnTicket('01-a.md', text({ blocked_by: '9' }))).toEqual([])
    expect(checkOwnTicket('01-a.md', 'nothing').map((failure) => failure.check)).toContain('shape')
  })
})

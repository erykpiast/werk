import { describe, expect, test } from 'bun:test'
import { checkOwn, MAX_LENGTH } from './own.ts'

function ticket(over: Partial<Record<string, string>> = {}): string {
  const part = {
    title: 'A title',
    cites: 'a, b',
    blocked_by: '',
    stories: '1',
    touches: 'map view',
    build: 'Text.',
    criteria: '- [ ] One.',
    checks: '- `make test`',
    ...over,
  }
  return `title: ${part.title}\ncites: ${part.cites}\nblocked_by: ${part.blocked_by}\nstories: ${part.stories}\ntouches: ${part.touches}\n\n## What to build\n\n${part.build}\n\n## Acceptance criteria\n\n${part.criteria}\n\n## Checks\n\n${part.checks}\n`
}
const run = (text: string) => checkOwn('01-x.md', text, 1)
const fields = (text: string) => run(text).failures.map((failure) => `${failure.check}/${failure.field}`)

describe('checkOwn', () => {
  test('passes a good ticket and returns its fields', () => {
    expect(run(ticket())).toEqual({ failures: [], ticket: { file: '01-x.md', number: 1, cites: ['a', 'b'], blockedBy: [], stories: [1] } })
  })
  test('empty cites, stories and checks pass', () => {
    expect(run(ticket({ cites: '', stories: '', checks: '' })).failures).toEqual([])
  })
  test('a missing Checks heading fails the shape check with its file', () => {
    const result = run(ticket().replace('## Checks', '## Nope'))
    expect(result.failures[0]).toMatchObject({ file: '01-x.md', check: 'shape', field: 'Checks' })
    expect(result.ticket).toBeUndefined()
  })
  test('an empty title, text and criteria fail', () => {
    expect(fields(ticket({ title: '', build: '', criteria: 'none' }))).toEqual([
      'title/title',
      'what-to-build/What to build',
      'criteria/Acceptance criteria',
    ])
  })
  test('a long ticket fails', () => {
    expect(fields(ticket({ build: 'x'.repeat(MAX_LENGTH) }))).toEqual(['length/file'])
  })
  test('a file path fails with its line', () => {
    const result = run(ticket({ build: 'Change core/a.ts now.' }))
    expect(result.failures).toHaveLength(1)
    expect(result.failures[0]).toMatchObject({
      check: 'paths',
      field: 'What to build',
      message: 'a ticket names no file path: "Change core/a.ts now."',
    })
  })
  test('a check that is not a make target fails with its line', () => {
    const result = run(ticket({ checks: '- `make test`\n- `bun test`' }))
    expect(result.failures[0]).toMatchObject({ check: 'checks', field: 'Checks', message: 'a check must be a make target: "- `bun test`"' })
  })
  test('bad numbers, card ids and touches fail', () => {
    expect(fields(ticket({ blocked_by: 'x', stories: '1, y', cites: 'a b' }))).toEqual(['blocked_by/blocked_by', 'stories/stories', 'cites/cites'])
    expect(fields(ticket({ touches: '' }))).toEqual(['touches/touches'])
    expect(fields(ticket({ touches: 'map view, core/map' }))).toContain('touches/touches')
  })
  test('a ticket with no number passes but is not returned as a ticket', () => {
    expect(checkOwn('x.md', ticket(), undefined)).toEqual({ failures: [] })
  })
})

import { expect, test } from 'bun:test'
import { formatBoard, formatCard, formatSubverbList, formatVerbList } from './format.ts'

const card = { id: 'what', kind: 'card' as const, title: 'What shop does', why: '', body: '', status: 'decided' as const, parent: null }

test('a card prints its id, title and status, and nothing for words it does not have', () => {
  expect(formatCard(card)).toBe('#what — What shop does\nstatus: decided\n')
})

test('a card with a parent, a why and a body prints each in turn', () => {
  expect(formatCard({ ...card, id: 'x', parent: 'what', why: 'Because.', body: 'The rule.' })).toBe(
    '#x — What shop does\nstatus: decided\nparent: #what\n\nBecause.\n\nThe rule.\n',
  )
})

test('the verb list aligns each usage with its summary', () => {
  expect(
    formatVerbList([
      { name: 'a', usage: 'a', summary: 'First' },
      { name: 'bb', usage: 'bb <x>', summary: 'Second' },
    ]),
  ).toBe('werk verbs:\n  a       First\n  bb <x>  Second\n')
  expect(formatVerbList([])).toBe('werk verbs:\n')
})

const at = { id: 'w/01', title: 'One', blockedBy: [], column: 'ready' as const, reason: '' }

test('the board prints each column with its tickets, then the archived line with actor and reason, then each set-aside line', () => {
  const text = formatBoard({
    tickets: [
      at,
      { ...at, id: 'w/02', title: 'Two', column: 'blocked', reason: 'waits for w/01' },
      { ...at, id: 'w/03', title: 'Three', archived: { by: 'eryk', reason: 'not needed' } },
    ],
    setAside: [{ line: 7, type: 'board:planned', id: 'w/09', why: 'w/09 is in done' }],
    target: null,
  })
  expect(text).toBe(
    [
      'blocked (1)',
      '  w/02  Two  — waits for w/01',
      'ready (1)',
      '  w/01  One',
      'building (0)',
      'merging (0)',
      'done (0)',
      'archived (1)',
      '  w/03  Three  [ready]  archived by eryk: not needed',
      'set aside (1)',
      '  line 7: board:planned w/09: w/09 is in done',
      '',
    ].join('\n'),
  )
})

test('an empty board prints empty columns and no set-aside section; a set-aside line with no ticket omits the id', () => {
  expect(formatBoard({ tickets: [], setAside: [], target: null })).not.toContain('set aside')
  expect(formatBoard({ tickets: [], setAside: [{ line: 1, type: 'board:target-set', why: 'x' }], target: null })).toContain(
    '  line 1: board:target-set: x',
  )
})

test('the ticket operations are listed with their usage', () => {
  expect(formatSubverbList([{ name: 'list', usage: 'list', summary: 'Print' }])).toBe('werk ticket operations:\n  list  Print\n')
})

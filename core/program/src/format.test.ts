import { expect, test } from 'bun:test'
import { newNode } from '@werk/map'
import { formatCard, formatVerbList, formatWarnings } from './format.ts'

const card = newNode('what', { title: 'What shop does', status: 'decided' })

test('a card prints its id, title and status, and nothing for words it does not have', () => {
  expect(formatCard(card)).toBe('#what — What shop does\nstatus: decided\n')
})

test('a card with a parent, a why and a body prints each in turn', () => {
  expect(formatCard({ ...card, id: 'x', parent: 'what', why: 'Because.', body: 'The rule.' })).toBe(
    '#x — What shop does\nstatus: decided\nparent: #what\n\nBecause.\n\nThe rule.\n',
  )
})

test('a ghost prints as proposed, with who decides and each waiver', () => {
  expect(formatCard({ ...card, ghost: true, status: 'open', who: 'you', noBasis: 'top', unchallenged: 'none' })).toBe(
    '#what — What shop does\nstatus: open (proposed)\nwho decides: you\nno basis: top\nunchallenged: none\n',
  )
})

test('an option and a source print their kind and their own words', () => {
  expect(formatCard(newNode('o', { kind: 'option', title: 'Opt', whyNot: 'Too slow.' }))).toBe(
    '#o — Opt\nkind: option\nstatus: open\nwhy not: Too slow.\n',
  )
  expect(formatCard(newNode('s', { kind: 'source', title: 'Src', url: 'https://x.test', finding: 'Found.' }))).toBe(
    '#s — Src\nkind: source\nstatus: open\nurl: https://x.test\nfinding: Found.\n',
  )
})

test('each link prints its reason under it, and a held link is marked', () => {
  const links = [
    { from: 'a', to: 'b', type: 'depends_on' as const, why: 'a takes b', held: true },
    { from: 'c', to: 'a', type: 'supported_by' as const, why: '', held: false },
  ]
  expect(formatCard(card, links)).toBe(
    '#what — What shop does\nstatus: decided\n\nlinks:\n  #a --depends_on--> #b (held)\n    a takes b\n  #c --supported_by--> #a\n',
  )
})

test('a warning names the line and the rule, one per line set aside', () => {
  expect(formatWarnings([])).toBe('')
  expect(
    formatWarnings([
      { line: 3, rule: 'no node #x' },
      { line: 9, rule: 'bad' },
    ]),
  ).toBe('warning: log line 3 is set aside: no node #x\nwarning: log line 9 is set aside: bad\n')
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

import { expect, test } from 'bun:test'
import type { IndexNode } from '@werk/wire'
import { chooseInText, filterCards, filterCommands, menuTrigger } from './composer-menu.ts'

const at = (text: string) => menuTrigger(text, text.length)
const node = (id: string, title = id, kind: IndexNode['kind'] = 'card'): IndexNode => ({
  id,
  kind,
  title,
  reason: '',
  status: 'decided',
  stale: false,
  postponed: false,
  parent: null,
})

test('a slash or a hash sign after whitespace or the start opens a menu on the word at the caret', () => {
  expect(at('/re')).toEqual({ trigger: '/', query: 're', start: 0, end: 3 })
  expect(at('look /re')).toEqual({ trigger: '/', query: 're', start: 5, end: 8 })
  expect(at('see\n#ab')).toEqual({ trigger: '#', query: 'ab', start: 4, end: 7 })
  expect(at('/')).toEqual({ trigger: '/', query: '', start: 0, end: 1 })
  expect(menuTrigger('/re and more', 3)).toEqual({ trigger: '/', query: 're', start: 0, end: 3 })
})

test('a trigger inside a word, a path, a URL or inline code opens none', () => {
  for (const text of ['src/a', '/src/app', 'a/re', 'x#ab', '`/re', '`#ab', '/a#b', '#a/b', '/a`', '#a#b', 'https://x.io', '/ab ', 'a '])
    expect(at(text)).toBeUndefined()
  expect(menuTrigger('', 0)).toBeUndefined()
})

test('a choice replaces the word with the trigger, the name and one space, and the caret goes after the space', () => {
  const trigger = menuTrigger('look /re now', 8)
  expect(trigger && chooseInText('look /re now', trigger, 'review')).toEqual({ text: 'look /review  now', caret: 13 })
  expect(chooseInText('#a', { trigger: '#', query: 'a', start: 0, end: 2 }, 'card-x')).toEqual({ text: '#card-x ', caret: 8 })
})

test('commands that start with the typed text are listed, case ignored', () => {
  const names = ['compact', 'review', 'Resume', 'init']
  expect(filterCommands(names, 're')).toEqual(['review', 'Resume'])
  expect(filterCommands(names, 'RE')).toEqual(['review', 'Resume'])
  expect(filterCommands(names, '')).toEqual(names)
  expect(filterCommands(names, 'x')).toEqual([])
})

test('cards list by id first, the exact id first of all, then by title, once each, and a bare hash lists nothing', () => {
  const nodes = [
    node('x-ab', 'Contains it'),
    node('abc', 'Prefix'),
    node('ab', 'Exact'),
    node('zz', 'Has ab in its title'),
    node('ab:opt0', 'An option', 'option'),
  ]
  expect(filterCards(nodes, 'ab').map((n) => n.id)).toEqual(['ab', 'abc', 'x-ab', 'zz'])
  expect(filterCards(nodes, '')).toEqual([])
  expect(filterCards(nodes, '  ')).toEqual([])
})

test('the card list stops at the limit of the header search', () => {
  const many = Array.from({ length: 30 }, (_, i) => node(`ab${i}`))
  expect(filterCards(many, 'ab')).toHaveLength(12)
})

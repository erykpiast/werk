// #chat-history: the rules of the Flow view's list of chats.
import { describe, expect, test } from 'bun:test'
import { ago, arrange, firstLine, inScope, isActive, matches, SHOWN, shownCount, stateOf, withLine } from '../web/chat-history-state.js'

const row = (name: string, extra: object = {}) => ({
  name,
  kind: 'chat',
  home: null as string | null,
  title: '',
  turns: 0,
  lines: 0,
  lastAt: null as string | null,
  preview: '',
  status: 'idle',
  dead: false,
  background: 0,
  ...extra,
})

describe('the state of a chat', () => {
  const idle = { open: false, asked: false }

  test('a question comes first, then a turn or a task, then a stopped agent', () => {
    expect(stateOf(row('a', { status: 'running' }), { open: true, asked: true })).toBe('waiting')
    expect(stateOf(row('a', { status: 'asking' }), idle)).toBe('waiting')
    for (const status of ['thinking', 'running', 'writing']) expect(stateOf(row('a', { status }), idle)).toBe('running')
    expect(stateOf(row('a', { background: 2 }), idle)).toBe('running')
    expect(stateOf(row('a', { dead: true }), { open: true, asked: false })).toBe('dead')
    expect(stateOf(row('a', { status: 'dead' }), idle)).toBe('dead')
  })

  test('an idle chat is open on the tab strip of this browser, and parked off it', () => {
    expect(stateOf(row('a'), { open: true, asked: false })).toBe('open')
    expect(stateOf(row('a'), idle)).toBe('parked')
    expect(isActive('open')).toBe(false)
    expect(isActive('waiting')).toBe(true)
  })
})

test('a chat is in a scope by its home card, and the whole map holds every chat', () => {
  const ids = new Set(['v0'])
  expect(inScope(row('a', { home: 'v0' }), ids)).toBe(true)
  expect(inScope(row('a', { home: 'how' }), ids)).toBe(false)
  expect(inScope(row('a'), ids)).toBe(false)
  expect(inScope(row('a'), null)).toBe(true)
})

test('the search reads the title, the name and the home card', () => {
  const r = row('v0-9', { title: 'Rebuild from scratch', home: 'chat-tabs' })
  for (const q of ['rebuild', 'V0-9', '#chat-tabs', ' ']) expect(matches(r, q)).toBe(true)
  expect(matches(r, 'diagram')).toBe(false)
})

describe('the order of the rows', () => {
  const states = (list: [string, string, string?][]) => list.map(([name, state, lastAt]) => row(name, { state, lastAt: lastAt ?? null }))

  test('by state, then the latest first', () => {
    const rows = states([
      ['old', 'parked', '1'],
      ['idle', 'open'],
      ['new', 'parked', '2'],
      ['busy', 'running'],
      ['ask', 'waiting'],
    ])
    expect(arrange(null, rows)).toEqual(['busy', 'ask', 'idle', 'new', 'old'])
  })

  test('a row keeps its place while it changes, and a new chat goes on top', () => {
    const before = ['a', 'b']
    const rows = states([
      ['a', 'parked'],
      ['b', 'running'],
      ['c', 'parked'],
    ])
    expect(arrange(before, rows)).toEqual(['c', 'a', 'b'])
    expect(arrange(['a', 'gone', 'b', 'c'], rows)).toEqual(['a', 'b', 'c'])
  })

  test('a chat that starts to run below the rows that show moves to the top', () => {
    const names = Array.from({ length: SHOWN + 2 }, (_, i) => `c${i}`)
    const rows = states(names.map((n) => [n, n === 'c7' ? 'running' : 'parked']))
    expect(arrange(names, rows)[0]).toBe('c7')
  })

  test('every running or waiting row shows', () => {
    const rows = states(Array.from({ length: SHOWN + 3 }, (_, i) => [`c${i}`, 'running']))
    expect(shownCount(rows)).toBe(SHOWN + 3)
    expect(shownCount([])).toBe(SHOWN)
  })
})

describe('a line that arrives', () => {
  const at = '2026-12-26T10:00:00.000Z'
  const later = '2026-12-26T10:01:00.000Z'

  test('counts, and a reply or a call becomes the preview', () => {
    const said = withLine(row('a'), { from: 'you', at, text: 'Fix the test\nplease' })
    expect(said).toMatchObject({ turns: 1, lines: 1, lastAt: at, title: 'Fix the test', preview: '' })
    const replied = withLine(said, { from: 'agent', at: later, text: '[t2 fix] I fix it.\nMore.' })
    expect(replied).toMatchObject({ turns: 1, lines: 2, preview: 'I fix it.', title: 'Fix the test' })
    const called = withLine(replied, { from: 'tool', at: '2026-12-26T10:02:00.000Z', text: 'Bash ls' })
    expect(called).toMatchObject({ lines: 3, preview: 'Bash ls' })
  })

  test('a line the assistant pane hides changes nothing', () => {
    const before = row('assistant', { kind: 'assistant' })
    expect(withLine(before, { from: 'result', at, text: 'SECRET' })).toBe(before)
    expect(withLine(before, { from: 'tool', at, text: 'Bash cat SECRET', id: 'm:1' })).toBe(before)
    expect(withLine(before, { from: 'agent', at, text: 'ok', own: true }).preview).toBe('ok')
  })

  test('a line the row already counts changes nothing', () => {
    const before = row('a', { lines: 4, lastAt: later })
    expect(withLine(before, { from: 'agent', at, text: 'old' })).toBe(before)
  })
})

test('a preview is the first line with text, and no longer than the column can use', () => {
  expect(firstLine('\n\n  one \ntwo')).toBe('one')
  expect(firstLine('x'.repeat(400))).toHaveLength(160)
  expect(firstLine('')).toBe('')
})

test('the age of the last line', () => {
  const now = Date.parse('2026-12-26T12:00:00.000Z')
  const before = (ms: number) => new Date(now - ms).toISOString()
  expect(ago(null, now)).toBe('—')
  expect(ago(before(20_000), now)).toBe('now')
  expect(ago(before(5 * 60_000), now)).toBe('5m ago')
  expect(ago(before(3 * 3_600_000), now)).toBe('3h ago')
  expect(ago(before(72 * 3_600_000), now)).toBe('3d ago')
})

// #chat-subagent-logs
describe('the row of a subagent', () => {
  const sub = (running: boolean) =>
    row('assistant/toolu_1', { title: 'count retries', sub: { of: 'assistant', running, topic: { id: 't2', slug: 'retries' } } })

  test('is running or done, whatever the tab strip and the questions say', () => {
    expect(stateOf(sub(true), { open: false, asked: false })).toBe('running')
    expect(stateOf(sub(false), { open: true, asked: true })).toBe('done')
    expect(isActive('done')).toBe(false)
  })

  test('is found by the word, its description and its topic, not by the id of its call', () => {
    for (const q of ['subagent', 'count', 't2', 'retries', 'assistant']) expect(matches(sub(false), q)).toBe(true)
    expect(matches(sub(false), 'toolu')).toBe(false)
  })

  test('a done one sorts among the parked chats, by time', () => {
    const rows = [
      row('parked-old', { state: 'parked', lastAt: '1' }),
      row('done-new', { state: 'done', lastAt: '3' }),
      row('parked-mid', { state: 'parked', lastAt: '2' }),
      row('open', { state: 'open', lastAt: '0' }),
    ]
    expect(arrange(null, rows)).toEqual(['open', 'done-new', 'parked-mid', 'parked-old'])
  })
})

import { expect, test } from 'bun:test'
import type { ChatUpdate, OpenAsk } from '@werk/wire'
import { emptyAside, firstLine, isBusy, reduceAside } from './chat-aside.ts'

const ask = (id: string): OpenAsk => ({ id, conversation: 'chat', tool: 'Bash', input: { command: 'ls' }, rules: [], directories: [] })
const up = (update: Record<string, unknown>) => ({ type: 'update', update: { conversation: 'chat', ...update } as ChatUpdate }) as const

test('a question is added once and removed when it closes, and several stack in order', () => {
  let aside = reduceAside(emptyAside(), up({ type: 'chat.ask', ask: ask('a') }))
  aside = reduceAside(aside, up({ type: 'chat.ask', ask: ask('b') }))
  aside = reduceAside(aside, up({ type: 'chat.ask', ask: ask('a') }))
  expect(aside.asks.map((a) => a.id)).toEqual(['a', 'b'])
  aside = reduceAside(aside, up({ type: 'chat.ask_closed', id: 'a', decision: 'allow' }))
  expect(aside.asks.map((a) => a.id)).toEqual(['b'])
})

test('a read replaces the state, and the death and the background count follow the updates', () => {
  let aside = reduceAside(emptyAside(), { type: 'loaded', asks: [ask('a')], dead: null, background: 2 })
  expect(aside).toEqual({ asks: [ask('a')], dead: null, background: 2 })
  aside = reduceAside(aside, up({ type: 'chat.dead', error: 'boom\nmore' }))
  expect(aside.dead).toBe('boom\nmore')
  aside = reduceAside(aside, up({ type: 'chat.dead', error: null }))
  aside = reduceAside(aside, up({ type: 'chat.background', count: 0 }))
  expect(aside).toEqual({ asks: [ask('a')], dead: null, background: 0 })
  expect(reduceAside(aside, up({ type: 'chat.turn_start', turn: 't' }))).toBe(aside)
})

test('the first line of an error is its first line with words, and a background task makes the conversation busy', () => {
  expect(firstLine('\nInvalid API key\nat x')).toBe('Invalid API key')
  expect(firstLine('   ')).toBe('')
  expect(isBusy(false, { ...emptyAside(), background: 1 })).toBe(true)
  expect(isBusy(false, emptyAside())).toBe(false)
  expect(isBusy(true, emptyAside())).toBe(true)
})

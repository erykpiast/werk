import { expect, test } from 'bun:test'
import type { Card, MapState } from '@werk/map'
import { appendedPrompt, buildRuleTitles, formatTitles, hasInstructions, parseSubagent } from './agent-prompt.ts'

const card = (id: string, parent: string | null, extra: Partial<Card> = {}): Card =>
  ({ id, kind: 'card', title: `Title of ${id}`, status: 'decided', ghost: false, parent, ...extra }) as Card

function mapOf(...cards: Card[]): MapState {
  return { cards: new Map(cards.map((c) => [c.id, c])), order: cards.map((c) => c.id) } as unknown as MapState
}

test('the titles hold the decided cards below how, a decided card below an open one included', () => {
  const map = mapOf(
    card('what', null),
    card('how', null),
    card('req', 'what'),
    card('b', 'how'),
    card('d', 'how', { status: 'open' }),
    card('e', 'd'),
    card('p', 'how', { ghost: true }),
    card('opt', null, { kind: 'option' }),
  )
  expect(buildRuleTitles(map)).toEqual([
    { id: 'b', title: 'Title of b' },
    { id: 'e', title: 'Title of e' },
  ])
})

test('a map with no decided build rule gives no list', () => {
  expect(buildRuleTitles(mapOf(card('what', null), card('how', null), card('x', 'how', { status: 'open' })))).toEqual([])
  expect(formatTitles([])).toBe('')
  expect(formatTitles([{ id: 'b', title: 'Rule' }])).toContain('- #b — Rule')
})

test('the instructions come first and the titles after them', () => {
  const text = appendedPrompt({ instructions: '# rules\n', projectCopy: undefined, titles: [{ id: 'b', title: 'Rule' }] }) as string
  expect(text.startsWith('# rules\n')).toBe(true)
  expect(text.indexOf('# rules')).toBeLessThan(text.indexOf('- #b — Rule'))
})

test('a project that holds the byte-equal file gets the titles and no second copy', () => {
  const parts = { instructions: '# rules\n', projectCopy: '# rules\n', titles: [{ id: 'b', title: 'Rule' }] }
  expect(hasInstructions(parts)).toBe(true)
  const text = appendedPrompt(parts) as string
  expect(text).not.toContain('# rules')
  expect(text).toContain('- #b — Rule')
  expect(appendedPrompt({ ...parts, titles: [] })).toBeUndefined()
  expect(hasInstructions({ instructions: '# rules\n', projectCopy: '# rules' })).toBe(false)
})

test('a project with no titles gets only the instructions', () => {
  expect(appendedPrompt({ instructions: '# rules\n', projectCopy: undefined, titles: [] })).toBe('# rules\n')
})

test('a subagent file gives its name, description, tools and prompt', () => {
  const file = '---\nname: scope\ndescription: Does a thing: well\ntools: Read, Grep\n---\n\nBody text.\n'
  expect(parseSubagent(file)).toEqual({
    name: 'scope',
    definition: { description: 'Does a thing: well', prompt: 'Body text.', tools: ['Read', 'Grep'] },
  })
  expect(parseSubagent('---\nname: a\ndescription: b\n---\nPrompt')?.definition).toEqual({ description: 'b', prompt: 'Prompt' })
  expect(parseSubagent('no header')).toBeUndefined()
  expect(parseSubagent('---\nname: a\n---\nPrompt')).toBeUndefined()
})

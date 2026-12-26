// questionsToAsk is pure: a diagram and the log in, the questions to propose out. A wrong rule
// asks twice or never, and both look like a normal map, so it sits under the 90% gate.
import { describe, expect, test } from 'bun:test'
import { askedIds, nounPhrase, questionId, questionsToAsk } from './diagram-ask.ts'
import { fold } from './fold.ts'
import { parseGrid } from './gridsys/parse.ts'
import type { Event, EventType } from './types.ts'

type Raw = [EventType, Record<string, unknown>]
const log = (...raws: Raw[]): Event[] =>
  raws.map(([type, payload], i) => ({ seq: i + 1, at: '2026-12-01T00:00:00.000Z', actor: 'agent' as const, type, payload }))
const card = (id: string, status = 'decided'): Raw => ['node.added', { id, kind: 'card', title: id, status }]

const DIAGRAM = `content
  chat["Chat pane | talks to the person"] @chat-card
  runner["Agent runner"] @runner-card
  cli["CLI"]
  chat -.-> runner
  runner -.->|how?| cli
  chat --> cli @chat-card
`
const doc = () => parseGrid(DIAGRAM)
const ask = (...raws: Raw[]) => {
  const events = log(...raws)
  return questionsToAsk(doc(), events, fold(events))
}

describe('questionId', () => {
  test('is derived from the two ends, so the same edge always gives the same id', () => {
    expect(questionId({ from: 'chat', to: 'runner' })).toBe('diagram-ask-chat--runner')
    expect(questionId({ from: 'Big_Part', to: 'x' })).toBe('diagram-ask-big_part--x')
  })
})

describe('nounPhrase', () => {
  test('lowercases a capitalised word and adds "the"', () => {
    expect(nounPhrase('Chat pane')).toBe('the chat pane')
  })
  test('keeps an acronym and a leading "the" as written', () => {
    expect(nounPhrase('CLI')).toBe('the CLI')
    expect(nounPhrase('MCP server')).toBe('the MCP server')
    expect(nounPhrase('The log')).toBe('the log')
    expect(nounPhrase('  runner ')).toBe('the runner')
  })
})

describe('askedIds', () => {
  test('collects every proposed or added id, and ignores other events and odd payloads', () => {
    const ids = askedIds(
      log(card('a'), ['node.proposed', { id: 'g' }], ['note.added', { id: 'n' }], ['node.proposed', {}], ['node.added', null as never]),
    )
    expect([...ids]).toEqual(['a', 'g'])
  })
})

describe('questionsToAsk', () => {
  test('asks one question per blank edge, in plain words, open for the person', () => {
    const qs = ask(card('what'), card('chat-card'), card('runner-card'))
    expect(qs.map((q) => [q.id, q.edge, q.title])).toEqual([
      ['diagram-ask-chat--runner', 'chat->runner', 'How does the chat pane talk to the agent runner?'],
      ['diagram-ask-runner--cli', 'runner->cli', 'How does the agent runner talk to the CLI?'],
    ])
    expect(qs[0].why).toContain('no decided card says how')
    expect(qs[0].body.startsWith('The chat pane and the agent runner are both parts')).toBe(true)
  })

  test('a decided edge is never asked about', () => {
    expect(ask(card('chat-card')).some((q) => q.edge === 'chat->cli')).toBe(false)
  })

  test('never asks twice: a question still a ghost, accepted, or discarded counts as asked', () => {
    const proposed: Raw = ['node.proposed', { id: 'diagram-ask-chat--runner', kind: 'card', title: 'q' }]
    expect(ask(proposed).map((q) => q.id)).toEqual(['diagram-ask-runner--cli'])
    expect(ask(proposed, ['change.discarded', { id: 'diagram-ask-chat--runner' }]).map((q) => q.id)).toEqual(['diagram-ask-runner--cli'])
    expect(ask(card('diagram-ask-runner--cli', 'open'), proposed)).toEqual([])
  })

  test('the same blank edge written twice gives one question', () => {
    const twice = parseGrid(`${DIAGRAM}  chat -.-> runner\n`)
    expect(questionsToAsk(twice, [], fold([])).filter((q) => q.edge === 'chat->runner')).toHaveLength(1)
  })

  test('the parent is the live card that made the "from" part', () => {
    expect(ask(card('what'), card('chat-card'), card('runner-card'))[0].parent).toBe('chat-card')
  })

  test('falls back to the "to" part\'s card when the "from" card is a ghost or missing', () => {
    const qs = ask(card('what'), ['node.proposed', { id: 'chat-card', kind: 'card', title: 'c' }], card('runner-card'))
    expect(qs[0].parent).toBe('runner-card')
  })

  test('falls back to the map root, and to no parent on a map with no root', () => {
    expect(ask(card('what'))[1].parent).toBe('what')
    expect(ask()[1].parent).toBeUndefined()
  })

  test('an end with no node line uses its id as the name', () => {
    const bare = parseGrid('content\n  a -.-> b\n')
    expect(questionsToAsk(bare, [], fold([]))[0].title).toBe('How does the a talk to the b?')
  })
})

// amend.ts — the facts a decided card must hold, and the refusals that keep them (#map-contract).
// Pure, so each case is one folded log and one call.
import { describe, expect, test } from 'bun:test'
import { acceptRefusal, amendRefusal, contractProblems, pendingChange } from './amend.ts'
import { fold } from './fold.ts'
import type { Event, EventType } from './types.ts'

type Line = [EventType, Record<string, unknown>]

const graph = (...lines: Line[]) =>
  fold(lines.map(([type, payload], i): Event => ({ seq: i + 1, at: '2026-10-21T10:00:00.000Z', actor: 'agent', type, payload })))

const kill = { trigger: 'event', form: 'manual', text: 'the person asks for another way' }
const card = (id: string, extra: Record<string, unknown> = {}): Line => [
  'node.added',
  { id, kind: 'card', title: id, status: 'decided', ...extra },
]
const ghost = (id: string, extra: Record<string, unknown> = {}): Line => [
  'node.proposed',
  { id, kind: 'card', title: id, status: 'decided', ...extra },
]
const option = (id: string): Line => ['node.added', { id, kind: 'option', title: id, why_not: 'worse' }]
const link = (from: string, to: string, type = 'depends_on'): Line => ['edge.added', { from, to, type }]

/** A decided card with each of the four facts: who, a basis, an option and a kill criterion. */
const complete = (): Line[] => [
  card('base'),
  card('c', { who: 'you' }),
  option('c:opt0'),
  link('c', 'base'),
  link('c:opt0', 'c', 'alternative_to'),
  ['kill.added', { id: 'c', criterion: kill }],
]

describe('contractProblems', () => {
  test('a card with none of the facts reports who, the basis and the kill criterion', () => {
    const problems = contractProblems(graph(card('c')), 'c')
    expect(problems).toHaveLength(3)
    expect(problems[0]).toContain('who is not set')
    expect(problems[1]).toContain('no depends_on edge')
  })

  test('a card that waits for the person also needs an option or a waiver', () => {
    expect(contractProblems(graph(card('c', { who: 'you' })), 'c').join('\n')).toContain('no alternative_to option')
    expect(contractProblems(graph(card('c', { who: 'you', noAlternative: true })), 'c').join('\n')).not.toContain('alternative_to option')
  })

  test('a card with the four facts reports nothing', () => {
    expect(contractProblems(graph(...complete()), 'c')).toEqual([])
  })

  test('the question for a kill criterion names the options of the card', () => {
    const g = graph(card('c'), option('c:opt0'), link('c:opt0', 'c', 'alternative_to'))
    expect(contractProblems(g, 'c').join('\n')).toContain('c:opt0')
  })

  test('a ghost counts its held edges, and at its accept only those whose ends the accept makes real', () => {
    const g = graph(ghost('base'), ghost('c', { who: 'me' }), link('c', 'base'), ['kill.added', { id: 'c', criterion: kill }])
    expect(contractProblems(g, 'c')).toEqual([])
    expect(contractProblems(g, 'c', {}, new Set(['c'])).join('\n')).toContain('no depends_on edge')
    expect(contractProblems(g, 'c', {}, new Set(['c', 'base']))).toEqual([])
  })
})

describe('amendRefusal', () => {
  const dropBasis = { dropEdge: { from: 'c', to: 'base', type: 'depends_on' as const } }

  test('a change that takes a fact from a decided card is refused, and names the fact', () => {
    expect(amendRefusal(graph(...complete()), 'c', dropBasis, true)).toContain('no depends_on edge')
    expect(amendRefusal(graph(...complete()), 'c', { patch: { who: undefined } }, true)).toContain('who is not set')
  })

  test('a change that keeps every fact goes through', () => {
    expect(amendRefusal(graph(...complete()), 'c', {}, true)).toBeUndefined()
  })

  test('without all, a fact that was missing before does not refuse the change', () => {
    const old = graph(card('c', { who: 'me', noBasis: true }))
    expect(amendRefusal(old, 'c', {}, true)).toContain('kill')
    expect(amendRefusal(old, 'c', {}, false)).toBeUndefined()
    expect(amendRefusal(old, 'c', { patch: { who: undefined } }, false)).toContain('who is not set')
  })

  test('an open card and a ghost are never refused', () => {
    expect(amendRefusal(graph(card('c', { status: 'open' })), 'c', {}, true)).toBeUndefined()
    expect(amendRefusal(graph(ghost('c')), 'c', {}, true)).toBeUndefined()
  })
})

describe('acceptRefusal', () => {
  const g = () => graph(ghost('base'), ghost('c', { who: 'me' }), link('c', 'base'), ['kill.added', { id: 'c', criterion: kill }])

  test('a decided ghost whose basis stays a ghost is refused, and accepting both goes through', () => {
    expect(acceptRefusal(g(), 'c', ['c'])).toContain('once accepted it would miss a fact')
    expect(acceptRefusal(g(), 'c', ['c', 'base'])).toBeUndefined()
  })

  test('an open ghost and a real card need no check', () => {
    expect(acceptRefusal(graph(ghost('o', { status: 'open' })), 'o', ['o'])).toBeUndefined()
    expect(acceptRefusal(graph(card('c')), 'c', ['c'])).toBeUndefined()
  })
})

describe('pendingChange', () => {
  test('takes the facts a proposal sets', () => {
    expect(pendingChange({ facts: { who: 'me' } } as never)).toEqual({ patch: { who: 'me' } })
    expect(pendingChange(undefined)).toEqual({ patch: {} })
  })
})

describe('#map-proposal-kill: a proposed kill criterion', () => {
  const next = { trigger: 'event' as const, form: 'manual' as const, state: 'monitored' as const, text: 'the median is over 100 ms' }
  const proposed = (change: Record<string, unknown>, ...more: Line[]) => [...more, ['change.proposed', { id: 'c', kill: change }] as Line]

  test('waits with the change, and the card keeps its criterion', () => {
    const c = graph(...proposed({ criterion: next, replaces: 0 }, ...complete())).nodes.get('c')!
    expect(c.kill).toEqual([expect.objectContaining({ text: kill.text })])
    expect(c.pending?.kill).toEqual({ criterion: next, replaces: 0 })
  })

  test('the accept puts it in the place of the one it replaces, or after it', () => {
    const texts = (change: Record<string, unknown>) =>
      graph(...proposed(change, ...complete()), ['change.accepted', { id: 'c' }])
        .nodes.get('c')!
        .kill!.map((k) => k.text)
    expect(texts({ criterion: next, replaces: 0 })).toEqual([next.text])
    expect(texts({ criterion: next })).toEqual([kill.text, next.text])
  })

  test('the discard drops it', () => {
    const c = graph(...proposed({ criterion: next, replaces: 0 }, ...complete()), ['change.discarded', { id: 'c' }]).nodes.get('c')!
    expect(c.kill).toEqual([expect.objectContaining({ text: kill.text })])
    expect(c.pending).toBeUndefined()
  })

  test('counts as the criterion that a decided card lacks, at the check of its accept', () => {
    const bare = graph(...proposed({ criterion: next }, card('c', { who: 'me', noBasis: true })))
    expect(amendRefusal(bare, 'c', pendingChange(bare.nodes.get('c')!.pending), true)).toBeUndefined()
    expect(amendRefusal(bare, 'c', {}, true)).toContain('kill')
  })
})

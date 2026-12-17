// src/proposers.ts is pure: a wrong rule names the wrong conversation and nothing throws.
import { describe, expect, test } from 'bun:test'
import { pendingProposals } from './proposers.ts'
import type { Event, Graph, GraphNode } from './types.ts'

let seq = 0
const ev = (type: string, id: string, convo?: string, at = '2026-12-17T10:00:00.000Z', extra = {}): Event =>
  ({ seq: ++seq, at, actor: 'agent', type, payload: { id, ...extra }, ...(convo ? { convo } : {}) }) as Event

const graph = (nodes: Partial<GraphNode>[]): Graph =>
  ({ nodes: new Map(nodes.map((n) => [n.id, { kind: 'card', title: n.id, ...n }])) }) as unknown as Graph

describe('pendingProposals (#chat-proposer-told)', () => {
  test('a ghost card and a pending change each name the conversation that proposed them', () => {
    const g = graph([
      { id: 'x', proposed: true },
      { id: 'y', pending: {} as never },
    ])
    const events = [
      ev('node.proposed', 'x', 'tab-a', '2026-12-17T10:00:00.000Z'),
      ev('change.proposed', 'y', 'tab-b', '2026-12-17T10:05:00.000Z'),
    ]
    expect(pendingProposals(events, g)).toEqual([
      { id: 'x', convo: 'tab-a', at: '2026-12-17T10:00:00.000Z' },
      { id: 'y', convo: 'tab-b', at: '2026-12-17T10:05:00.000Z' },
    ])
  })

  test('a card proposed again belongs to the conversation that proposed it last', () => {
    const g = graph([{ id: 'x', proposed: true }])
    const events = [ev('node.proposed', 'x', 'tab-a'), ev('node.proposed', 'x', 'tab-b', '2026-12-17T11:00:00.000Z')]
    expect(pendingProposals(events, g)).toEqual([{ id: 'x', convo: 'tab-b', at: '2026-12-17T11:00:00.000Z' }])
  })

  test('a proposal with no recorded conversation is left out', () => {
    const g = graph([{ id: 'x', proposed: true }])
    expect(pendingProposals([ev('node.proposed', 'x')], g)).toEqual([])
  })

  test('a card with nothing pending is left out', () => {
    const g = graph([{ id: 'x' }])
    expect(pendingProposals([ev('node.proposed', 'x', 'tab-a')], g)).toEqual([])
  })

  test('an option, a source and a proposed removal are left out', () => {
    const g = graph([
      { id: 'x:opt0', kind: 'option', proposed: true },
      { id: 's', kind: 'source', proposed: true },
      { id: 'z', pending: { remove: true } as never },
    ])
    const events = [ev('node.proposed', 'x:opt0', 'tab-a'), ev('node.proposed', 's', 'tab-a'), ev('change.proposed', 'z', 'tab-a')]
    expect(pendingProposals(events, g)).toEqual([])
  })

  test('an event without a card id is skipped', () => {
    const g = graph([{ id: 'x', proposed: true }])
    const odd = { seq: 99, at: '2026-12-17T10:00:00.000Z', actor: 'agent', type: 'node.proposed', payload: {}, convo: 'tab-a' } as Event
    expect(pendingProposals([odd], g)).toEqual([])
  })
})

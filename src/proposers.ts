/**
 * #chat-proposer-told: which conversation proposed each card or amend that waits for the
 * person's ✓.
 *
 * A command that a chat agent runs records its conversation on every event it appends. The
 * event that made a proposal is the latest `node.proposed` or `change.proposed` of its id, so
 * a card proposed again after a discard belongs to the conversation that proposed it last.
 */
import type { Event, Graph } from './types.ts'

export type Proposal = {
  id: string
  convo: string
  /** When the proposal was made. */
  at: string
}

const PROPOSES = new Set(['node.proposed', 'change.proposed'])

/**
 * Every card with a pending proposal that a conversation made: a ghost card, or a change to a
 * real card. An option or a source rides with its card, and a proposed removal is answered by
 * the Next line, so neither is listed. A proposal with no recorded conversation is left out.
 */
export function pendingProposals(events: Event[], g: Graph): Proposal[] {
  const by = new Map<string, Event>()
  for (const e of events) if (PROPOSES.has(e.type) && typeof e.payload?.id === 'string') by.set(e.payload.id, e)
  const out: Proposal[] = []
  for (const node of g.nodes.values()) {
    if (node.kind !== 'card' || (!node.proposed && !node.pending) || node.pending?.remove) continue
    const e = by.get(node.id)
    if (e?.convo) out.push({ id: node.id, convo: e.convo, at: e.at })
  }
  return out
}

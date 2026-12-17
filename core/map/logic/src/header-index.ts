import { deriveMarks } from './marks.ts'
import { type Rollup, rollups } from './rollup.ts'
import type { CardStatus, MapState, NodeKind } from './state.ts'

/** One real node as the header reads it: enough to draw a path, a search result and a count, with no body. */
export interface IndexNode {
  id: string
  kind: NodeKind
  title: string
  /** The node's reason: a card's why. */
  reason: string
  status: CardStatus
  /** The marks are not read into the index yet, so both flags are false. */
  stale: boolean
  postponed: boolean
  parent: string | null
  /** The counts over the node's refines subtree, or null for a node that is not a card (#ui-counts). */
  rollup?: Rollup | null
}

/** Every real node in map order. A ghost is left out, and a removed node is not in the map. */
export function headerIndex(state: MapState): IndexNode[] {
  const nodes: IndexNode[] = []
  const counts = rollups(state, deriveMarks(state))
  for (const id of state.order) {
    const card = state.cards.get(id)
    if (!card || card.ghost) continue
    nodes.push({
      id,
      kind: card.kind,
      title: card.title,
      reason: card.kind === 'option' ? card.whyNot : card.kind === 'source' ? card.finding : card.why,
      status: card.status,
      stale: false,
      postponed: false,
      parent: card.parent,
      rollup: counts.get(id) ?? null,
    })
  }
  return nodes
}

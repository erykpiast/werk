import type { Removed } from '../events.ts'
import type { FoldRegistry } from '../fold-registry.ts'
import { lastOptionRefusal } from '../decide.ts'
import { applyRemoval, outRefusal } from '../removal.ts'
import { isRoot, type MapState } from '../state.ts'
import { childrenOf } from '../tree.ts'

/** The rule that keeps a node out of a removal, shared with the proposal of a removal. */
export function removalRefusal(state: MapState, id: string, reparent: boolean): string | undefined {
  const out = outRefusal(state, id)
  if (out) return out
  const node = state.cards.get(id)
  if (!node) return `no node #${id} in the map`
  if (isRoot(id)) return `#${id} is a top card and is never removed`
  if (node.ghost) return `#${id} is a ghost: a ghost is discarded, not removed, so run werk discard ${id}`
  if (node.kind === 'excerpt') return `#${id} is an excerpt: it goes with the card that cites it, so remove that card`
  if (node.kind === 'source') return `#${id} is a source: it goes with the last card that cites it, so remove that card`
  if (node.kind === 'option') {
    const lost = lastOptionRefusal(state, id)
    if (lost) return lost
  }
  if (reparent && node.parent === null && childrenOf(state, id).length > 0) return `#${id} has children and no parent: its children cannot move up`
  return undefined
}

/** A removal takes the node, and the fold works out the rest and keeps that record for the restore. */
export function registerRemoved(registry: FoldRegistry): void {
  registry.register<Removed>(
    'map:removed',
    (state, { id, reparent, at }) => applyRemoval(state, id, reparent === true, at),
    (state, { id, reparent }) => removalRefusal(state, id, reparent === true),
  )
}

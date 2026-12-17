import type { Discarded } from '../events.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'
import { outRefusal } from '../removal.ts'
import { childrenOf, removeNode } from '../tree.ts'

const check: WriteCheck<Discarded> = (state, { id }) => {
  const out = outRefusal(state, id)
  if (out) return out
  const node = state.cards.get(id)
  if (!node) return `no node #${id} in the map`
  if (!node.ghost) return `#${id} is real: only a ghost is discarded, and a real card is removed by the person`
  const child = childrenOf(state, id)[0]
  return child ? `#${id} still has the child #${child.id}: a child leaves before its parent` : undefined
}

/** A discard drops one ghost and every link that touches it. */
export function registerDiscarded(registry: FoldRegistry): void {
  registry.register<Discarded>('map:discarded', (state, { id }) => removeNode(state, id), check)
}

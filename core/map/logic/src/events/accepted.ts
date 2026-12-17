import type { Accepted } from '../events.ts'
import { outRefusal } from '../removal.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'

const check: WriteCheck<Accepted> = (state, { id }) => {
  const out = outRefusal(state, id)
  if (out) return out
  const node = state.cards.get(id)
  if (!node) return `no node #${id} in the map`
  if (!node.ghost) return `#${id} is already real: only a ghost is accepted`
  const above = node.parent === null ? undefined : state.cards.get(node.parent)
  return above?.ghost ? `#${id} sits under the ghost #${above.id}: a parent becomes real before its child` : undefined
}

/** An accept makes one ghost real. Its held links go live by themselves, because a link is held only while an end is a ghost. */
export function registerAccepted(registry: FoldRegistry): void {
  registry.register<Accepted>(
    'map:accepted',
    (state, { id }) => {
      const node = state.cards.get(id)
      if (node) node.ghost = false
    },
    check,
  )
}

import type { Moved } from '../events.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'
import { outRefusal } from '../removal.ts'
import { isRoot } from '../state.ts'
import { dropLineageLinks, isAncestor } from '../tree.ts'

const check: WriteCheck<Moved> = (state, { id, parent }) => {
  const out = outRefusal(state, id, parent)
  if (out) return out
  const card = state.cards.get(id)
  const above = state.cards.get(parent)
  if (card?.kind !== 'card') return `no card #${id} in the map`
  if (above?.kind !== 'card') return `no card #${parent} to move #${id} under`
  if (isRoot(id)) return `#${id} is a top card and does not move`
  if (id === parent || isAncestor(state, id, parent)) return `#${parent} sits below #${id}: the move would close a loop`
  if (!card.ghost && above.ghost)
    return `#${id} is real and #${parent} is a ghost: a real card never sits under a ghost, so the person accepts #${parent} first`
  return undefined
}

/** A move changes the parent. A depends_on link that now joins a card to its own ancestor or descendant goes with it. */
export function registerMoved(registry: FoldRegistry): void {
  registry.register<Moved>(
    'map:moved',
    (state, { id, parent }) => {
      const card = state.cards.get(id)
      if (card) card.parent = parent
      state.parentLines.set(id, state.line)
      dropLineageLinks(state)
    },
    check,
  )
}

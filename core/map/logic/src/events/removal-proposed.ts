import type { RemovalProposed } from '../events.ts'
import type { FoldRegistry } from '../fold-registry.ts'
import { removalRefusal } from './removed.ts'

/** A proposed removal is a pending change on the real card. A card holds at most one. */
export function registerRemovalProposed(registry: FoldRegistry): void {
  registry.register<RemovalProposed>(
    'map:removal-proposed',
    (state, { id, reparent }) => {
      const card = state.cards.get(id)
      if (card) card.pending = { kind: 'removal', reparent: reparent === true }
    },
    (state, { id, reparent }) => {
      const refusal = removalRefusal(state, id, reparent === true)
      if (refusal) return refusal
      return state.cards.get(id)?.pending ? `#${id} already has a pending change: the person accepts it or discards it first` : undefined
    },
  )
}

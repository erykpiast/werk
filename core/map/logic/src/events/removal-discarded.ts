import type { RemovalDiscarded } from '../events.ts'
import type { FoldRegistry } from '../fold-registry.ts'
import { outRefusal } from '../removal.ts'

/** A discard of a pending removal drops it, and the card stays. */
export function registerRemovalDiscarded(registry: FoldRegistry): void {
  registry.register<RemovalDiscarded>(
    'map:removal-discarded',
    (state, { id }) => {
      const card = state.cards.get(id)
      if (card) card.pending = null
    },
    (state, { id }) =>
      outRefusal(state, id) ?? (state.cards.get(id)?.pending?.kind === 'removal' ? undefined : `#${id} has no pending change to discard`),
  )
}

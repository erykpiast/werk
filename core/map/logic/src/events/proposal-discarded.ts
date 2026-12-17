import type { ProposalDiscarded } from '../events.ts'
import type { FoldRegistry } from '../fold-registry.ts'
import { outRefusal } from '../removal.ts'

/** A discard of a pending change of words drops it, and the card keeps its words. */
export function registerProposalDiscarded(registry: FoldRegistry): void {
  registry.register<ProposalDiscarded>(
    'map:proposal-discarded',
    (state, { id }) => {
      const card = state.cards.get(id)
      if (card) card.pending = null
    },
    (state, { id }) => {
      const out = outRefusal(state, id)
      if (out) return out
      return state.cards.get(id)?.pending?.kind === 'words' ? undefined : `#${id} has no pending change of words to discard`
    },
  )
}

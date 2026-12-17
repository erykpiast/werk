import type { KillCleared } from '../events.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'

const check: WriteCheck<KillCleared> = (state, { id }) => {
  const card = state.cards.get(id)
  if (card?.kind !== 'card') return `no card #${id} in the map`
  if (card.status === 'decided')
    return `#${id} is decided and needs a kill criterion: add the new one first, and a clear is for a card that is not decided`
  return undefined
}

/** A clear drops every kill criterion of a card that is not decided. */
export function registerKillCleared(registry: FoldRegistry): void {
  registry.register<KillCleared>(
    'map:kill-cleared',
    (state, { id }) => {
      const card = state.cards.get(id)
      if (card) card.kills = []
    },
    check,
  )
}

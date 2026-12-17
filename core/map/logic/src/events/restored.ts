import type { Restored } from '../events.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'
import { applyRestore, removalHolding } from '../removal.ts'

const check: WriteCheck<Restored> = (state, { id }) => {
  if (state.cards.has(id)) return `#${id} is in the map: only a removed node is restored`
  if (!state.removed.has(id)) return `no removed node #${id}: werk removed lists what is out`
  const removal = state.removals.find((each) => each.id === id)
  if (!removal) return `#${id} went out with #${removalHolding(state, id)?.id}: restore #${removalHolding(state, id)?.id} and it comes back with it`
  const parent = removal.parent
  if (parent !== null && state.removed.has(parent)) {
    const first = removalHolding(state, parent)?.id ?? parent
    return `#${id} sat under #${parent}, which is still removed: restore #${first} first`
  }
  return undefined
}

/** A restore brings back exactly the nodes of one removal, and the children that the removal moved up go back under the card. */
export function registerRestored(registry: FoldRegistry): void {
  registry.register<Restored>('map:restored', (state, { id }) => applyRestore(state, id), check)
}

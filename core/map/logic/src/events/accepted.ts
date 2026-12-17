import type { Accepted } from '../events.ts'
import { decideCheck, formatMissing } from '../decide.ts'
import { deriveMarks } from '../marks.ts'
import { outRefusal } from '../removal.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'

const check: WriteCheck<Accepted> = (state, { id }) => {
  const out = outRefusal(state, id)
  if (out) return out
  const node = state.cards.get(id)
  if (!node) return `no node #${id} in the map`
  if (!node.ghost) return `#${id} is already real: only a ghost is accepted`
  const above = node.parent === null ? undefined : state.cards.get(node.parent)
  if (above?.ghost) return `#${id} sits under the ghost #${above.id}: a parent becomes real before its child`
  // An excerpt is decided from the start by the quote and holds only words, so the contract of a card does not apply to it (#map-excerpt-frozen).
  if (node.status !== 'decided' || node.kind === 'excerpt') return undefined
  // A card decided as a ghost counted its held links. Once real it counts only live ones, so the check runs again on the real card.
  const real = { ...state, cards: new Map(state.cards).set(id, { ...node, ghost: false }) }
  const missing = decideCheck(real, id, deriveMarks(real))
  return missing.length > 0 ? `#${id} was decided as a ghost and does not hold once real. ${formatMissing(id, missing)}` : undefined
}

/** An accept makes one ghost real. A card decided as a ghost must pass the decide check as a real card. Its held links go live by themselves, because a link is held only while an end is a ghost. */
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

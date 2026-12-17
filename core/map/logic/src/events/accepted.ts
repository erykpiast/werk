import type { Accepted } from '../events.ts'
import { decideCheck, formatMissing } from '../decide.ts'
import { deriveMarks } from '../marks.ts'
import { outRefusal } from '../removal.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'
import { type Card, isRoot, type MapState, type PendingWords } from '../state.ts'
import { reasonsProblem } from './proposed.ts'

/** The card as it reads once the proposal is in: the new who and waivers, which the decide check reads. */
const amended = (card: Card, pending: PendingWords): Card => ({
  ...card,
  who: pending.who ?? card.who,
  noBasis: pending.noBasis ?? card.noBasis,
  unchallenged: pending.unchallenged ?? card.unchallenged,
})

/** An accept of a proposal on a decided card is an amend: the decide check runs on the new version, and it must keep every fact (#map-frozen). */
function amendRefusal(state: MapState, node: Card, pending: PendingWords): string | undefined {
  const reasons = reasonsProblem(state, node.id, pending.reasons)
  if (reasons) return reasons
  if (node.status !== 'decided' || isRoot(node.id)) return undefined
  const next = { ...state, cards: new Map(state.cards).set(node.id, amended(node, pending)) }
  const missing = decideCheck(next, node.id, deriveMarks(next))
  return missing.length > 0
    ? `the change to #${node.id} is an amend and the new version does not hold. ${formatMissing(node.id, missing)}`
    : undefined
}

const check: WriteCheck<Accepted> = (state, { id }) => {
  const out = outRefusal(state, id)
  if (out) return out
  const node = state.cards.get(id)
  if (!node) return `no node #${id} in the map`
  if (!node.ghost) {
    if (node.pending?.kind === 'words') return amendRefusal(state, node, node.pending)
    return `#${id} is already real: only a ghost or a pending change is accepted`
  }
  const above = node.parent === null ? undefined : state.cards.get(node.parent)
  if (above?.ghost) return `#${id} sits under the ghost #${above.id}: a parent becomes real before its child`
  // An excerpt is decided from the start by the quote and holds only words, so the contract of a card does not apply to it (#map-excerpt-frozen).
  if (node.status !== 'decided' || node.kind === 'excerpt') return undefined
  // A card decided as a ghost counted its held links. Once real it counts only live ones, so the check runs again on the real card.
  const real = { ...state, cards: new Map(state.cards).set(id, { ...node, ghost: false }) }
  const missing = decideCheck(real, id, deriveMarks(real))
  return missing.length > 0 ? `#${id} was decided as a ghost and does not hold once real. ${formatMissing(id, missing)}` : undefined
}

/**
 * An accept makes one ghost real, or commits the pending change of words on a real card.
 * A card decided as a ghost must pass the decide check as a real card. Its held links go live by themselves, because a link is held only while an end is a ghost.
 * The commit on a decided card is an amend: it clears the card's own stale marks and marks the next hop with the change "amended".
 */
export function registerAccepted(registry: FoldRegistry): void {
  registry.register<Accepted>(
    'map:accepted',
    (state, { id, at }) => {
      const node = state.cards.get(id)
      if (!node) return
      const pending = node.pending
      if (node.ghost || pending?.kind !== 'words') {
        node.ghost = false
        return
      }
      if (pending.title !== undefined) node.title = pending.title
      if (pending.why !== undefined) node.why = pending.why
      if (pending.body !== undefined) node.body = pending.body
      Object.assign(node, amended(node, pending))
      for (const reason of pending.reasons) {
        const link = state.links.find((each) => each.type === 'depends_on' && each.from === id && each.to === reason.to)
        if (link) link.why = reason.why
      }
      node.pending = null
      if (node.status !== 'decided') return
      state.reviews.set(id, state.line)
      state.changes.push({ id, kind: 'amended', why: pending.why ?? pending.title ?? '', at, line: state.line })
    },
    check,
  )
}

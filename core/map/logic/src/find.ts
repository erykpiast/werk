import { deriveMarks } from './marks.ts'
import type { Card, MapState } from './state.ts'

/**
 * The real cards that an agent can work on now, in the refines subtree of one card or of every tree, breadth first (#agents-find).
 * A card is listed when it is open or proto and carries no stale, paused or postponed mark. The card itself comes first.
 * Options, sources, excerpts and ghosts are never listed. The walk goes through a card that is left out.
 */
export function findWork(state: MapState, scope?: string): Card[] {
  const marks = deriveMarks(state)
  const real = (card: Card | undefined): card is Card => card?.kind === 'card' && !card.ghost
  const children = new Map<string | null, Card[]>()
  for (const id of state.order) {
    const card = state.cards.get(id)
    if (!real(card)) continue
    const list = children.get(card.parent)
    if (list) list.push(card)
    else children.set(card.parent, [card])
  }
  const start = scope === undefined ? (children.get(null) ?? []) : [state.cards.get(scope)].filter(real)
  const seen = new Set<string>()
  const found: Card[] = []
  for (let level = start; level.length > 0; ) {
    const next: Card[] = []
    for (const card of level) {
      if (seen.has(card.id)) continue
      seen.add(card.id)
      const waits = marks.stale.has(card.id) || marks.paused.has(card.id) || marks.postponed.has(card.id)
      if ((card.status === 'open' || card.status === 'proto') && !waits) found.push(card)
      next.push(...(children.get(card.id) ?? []))
    }
    level = next
  }
  return found
}

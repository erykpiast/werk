import { deriveMarks, type MarkSet } from './marks.ts'
import type { Card, MapState } from './state.ts'

/**
 * The counts over a card and its refines subtree (#map-rollup, #ui-counts).
 * The four statuses add up to `cards`. The marks cut across them and are counted apart.
 */
export interface Rollup {
  /** The card and every real card below it. */
  cards: number
  /** Open cards that are not postponed. */
  open: number
  proto: number
  decided: number
  /** The postponed cards themselves: the hatched part of the bar. */
  postponedCards: number
  /** The postponed ring: the postponed cards and the cards they pause, but not a card that is also stale. */
  postponed: number
  stale: number
  /** Decided cards that the person decides and whose author stated that no option was weighed. */
  unchallenged: number
}

const EMPTY: Rollup = { cards: 0, open: 0, proto: 0, decided: 0, postponedCards: 0, postponed: 0, stale: 0, unchallenged: 0 }

/** The rollup of one card on its own: itself alone, counted in the buckets it falls in. */
function own(card: Card, marks: MarkSet): Rollup {
  const postponedCard = marks.postponed.has(card.id)
  const stale = marks.stale.has(card.id)
  return {
    cards: 1,
    open: card.status === 'open' && !postponedCard ? 1 : 0,
    proto: card.status === 'proto' ? 1 : 0,
    decided: card.status === 'decided' ? 1 : 0,
    postponedCards: postponedCard ? 1 : 0,
    postponed: (postponedCard || marks.paused.has(card.id)) && !stale ? 1 : 0,
    stale: stale ? 1 : 0,
    unchallenged: card.status === 'decided' && card.who === 'you' && card.unchallenged !== '' ? 1 : 0,
  }
}

const add = (a: Rollup, b: Rollup): Rollup => ({
  cards: a.cards + b.cards,
  open: a.open + b.open,
  proto: a.proto + b.proto,
  decided: a.decided + b.decided,
  postponedCards: a.postponedCards + b.postponedCards,
  postponed: a.postponed + b.postponed,
  stale: a.stale + b.stale,
  unchallenged: a.unchallenged + b.unchallenged,
})

/**
 * The rollup of every real card, over its refines subtree. A ghost and anything that is not a card count nowhere,
 * so a ghost has no rollup. A loop in a hand-written log counts each card once.
 */
export function rollups(state: MapState, marks: MarkSet = deriveMarks(state)): Map<string, Rollup> {
  const children = new Map<string, string[]>()
  for (const id of state.order) {
    const card = state.cards.get(id)
    if (card?.kind !== 'card' || card.ghost || card.parent === null) continue
    const list = children.get(card.parent)
    if (list) list.push(id)
    else children.set(card.parent, [id])
  }
  const out = new Map<string, Rollup>()
  const visit = (id: string, path: Set<string>): Rollup => {
    const done = out.get(id)
    if (done) return done
    const card = state.cards.get(id) as Card
    let total = own(card, marks)
    path.add(id)
    for (const child of children.get(id) ?? []) if (!path.has(child)) total = add(total, visit(child, path))
    path.delete(id)
    out.set(id, total)
    return total
  }
  for (const id of state.order) {
    const card = state.cards.get(id)
    if (card?.kind === 'card' && !card.ghost) visit(id, new Set())
  }
  return out
}

/** The rollup of one real card, or undefined for a ghost, a node that is not a card, and an id the map does not hold. */
export const rollupOf = (state: MapState, id: string, marks?: MarkSet): Rollup | undefined => rollups(state, marks).get(id)

/** The rollup of a node that is not a card: it counts nothing, so no counts show. */
export const NO_ROLLUP: Rollup = EMPTY

/** The words of the counts above zero, in the order of #ui-counts: the total, the dots, then the rings. A card with no children has none to show. */
export function rollupLine(rollup: Rollup): string | undefined {
  if (rollup.cards <= 1) return undefined
  const parts = [`${rollup.cards} cards`]
  for (const [count, word] of [
    [rollup.open, 'open'],
    [rollup.proto, 'proto'],
    [rollup.decided, 'decided'],
    [rollup.unchallenged, 'unchallenged'],
    [rollup.stale, 'stale'],
    [rollup.postponed, 'postponed'],
  ] as const)
    if (count > 0) parts.push(`${count} ${word}`)
  return parts.join(', ')
}

import { type LinkSections, linkSections } from './card-links.ts'
import { deriveMarks } from './marks.ts'
import { type PendingView, pendingView, type RemoveOffer, removeOffer } from './pending-view.ts'
import { proofOf } from './read.ts'
import { NO_ROLLUP, type Rollup, rollups } from './rollup.ts'
import type { Card, CardStatus, MapState, NodeKind, Who } from './state.ts'
import { ancestors, childrenOf } from './tree.ts'

/** One card as a tile of a grid shows it: enough to rank a branch without opening it (#ui-subcards). */
export interface TileView {
  id: string
  kind: NodeKind
  title: string
  /** The node's reason: a card's why, an option's reason for losing, a source's finding. */
  reason: string
  status: CardStatus
  /** A proposed node: drawn with the look of a new card until the person accepts it. */
  ghost: boolean
  /** The kind of change that waits for the person on this real card: new words, or a removal. */
  pending: 'words' | 'removal' | null
  stale: boolean
  postponed: boolean
  paused: boolean
  who: Who | null
  /** Decided by the person with no option weighed, as the author stated. */
  unchallenged: boolean
  /** The real cards below this one in the tree. */
  below: number
  /** The excerpts and sources that this card cites. */
  evidence: number
}

/** The open card as its page needs it: the hero, the sub-card tiles and the options. */
export interface CardView {
  hero: TileView & {
    body: string
    /** A change waits for the person on this card. */
    proposed: boolean
    /** A reviewer reads this stale card now (#map-review-live). Only the server knows it, since it checks a process. */
    reviewing?: boolean
    /** The pending change, read as marks, as the text the card will have, or as a removal. */
    change: PendingView | null
    /** What the ✕ offers, or null when the card has no ✕. */
    remove: RemoveOffer | null
    /** How many cards sit above it, so a title can shrink with depth. */
    depth: number
    /** The counts over this card and everything below it. */
    rollup: Rollup
  }
  /** From the top card down to the open card, each with its title. */
  trail: { id: string; title: string }[]
  /** The real sub-cards in log order, then the proposed ones. */
  subcards: TileView[]
  /** The options weighed against the card, real ones first. */
  options: TileView[]
  /** Every id the map can open, for the references in the card's text. */
  ids: string[]
  /** The kill criteria, the neighbours with their link reasons, the explanation of each mark and the thread of notes. */
  sections: LinkSections
}

const reasonOf = (card: Card): string => (card.kind === 'option' ? card.whyNot : card.kind === 'source' ? card.finding : card.why)

function countBelow(state: MapState, id: string): number {
  const seen = new Set<string>([id])
  const todo = [id]
  while (todo.length > 0) {
    for (const child of childrenOf(state, todo.pop() as string)) {
      if (child.ghost || seen.has(child.id)) continue
      seen.add(child.id)
      todo.push(child.id)
    }
  }
  return seen.size - 1
}

/** The real cards first, then the proposed ones, each group in its own order. */
const realFirst = (tiles: TileView[]): TileView[] => [...tiles.filter((tile) => !tile.ghost), ...tiles.filter((tile) => tile.ghost)]

/**
 * The page of one card, or undefined when the map holds no real node with that id.
 * A proposed node has no page of its own: it shows as a tile on the page of its parent.
 */
export function cardView(state: MapState, id: string): CardView | undefined {
  const open = state.cards.get(id)
  if (!open || open.ghost) return undefined
  const marks = deriveMarks(state)
  const counts = rollups(state, marks)
  const tile = (card: Card): TileView => {
    const proof = proofOf(state, card.id)
    return {
      id: card.id,
      kind: card.kind,
      title: card.title,
      reason: reasonOf(card),
      status: card.status,
      ghost: card.ghost,
      pending: card.pending?.kind ?? null,
      stale: marks.stale.has(card.id),
      postponed: marks.postponed.has(card.id),
      paused: marks.paused.has(card.id),
      who: card.who,
      unchallenged: card.status === 'decided' && card.who === 'you' && card.unchallenged !== '',
      below: countBelow(state, card.id),
      evidence: [...proof.excerpts, ...proof.sources].filter((node) => !node.ghost).length,
    }
  }
  const up = ancestors(state, id)
  const trail = [...up].reverse().map((each) => ({ id: each, title: state.cards.get(each)?.title ?? each }))
  trail.push({ id, title: open.title })
  return {
    hero: {
      ...tile(open),
      body: open.body,
      proposed: open.pending !== null,
      change: pendingView(state, open),
      remove: removeOffer(state, open),
      depth: up.length,
      rollup: counts.get(id) ?? NO_ROLLUP,
    },
    trail,
    subcards: realFirst(
      state.order
        .map((each) => state.cards.get(each))
        .filter((card): card is Card => card?.parent === id && card.kind === 'card')
        .map(tile),
    ),
    options: realFirst(proofOf(state, id).options.map(tile)),
    ids: [...state.cards.keys()],
    sections: linkSections(state, open),
  }
}

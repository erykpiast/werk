import type { Plan } from '../events.ts'
import type { Card, MapState } from '../state.ts'
import { ancestors, childrenOf } from '../tree.ts'
import { requireId } from './shared.ts'

/** The ghost options of a card, and the ghost sources it cites. */
function attachments(state: MapState, cardId: string): Card[] {
  const found: Card[] = []
  for (const link of state.links) {
    const optionOf = link.type === 'alternative_to' && link.to === cardId ? link.from : undefined
    const sourceOf = link.type === 'supported_by' && link.from === cardId ? link.to : undefined
    const node = state.cards.get(optionOf ?? sourceOf ?? '')
    if (node?.ghost) found.push(node)
  }
  return found
}

/**
 * An accept makes real the ghost, its ghost refines ancestors up to the first real card, and the ghost
 * options and sources of every card it commits. It never takes a ghost the card depends on.
 * The events run parents first, so each card becomes real after its parent.
 */
export function planAccept(state: MapState, request: { id: string }): Plan {
  const id = requireId(request.id, 'an accept')
  const node = state.cards.get(id)
  if (node?.pending?.kind === 'words') {
    const amend = node.status === 'decided'
    return {
      events: [{ type: 'map:accepted', id }],
      lines: [
        amend
          ? `accepted the change to #${id}: an amend, so the cards that depend on it and its children are marked stale`
          : `accepted the change to #${id}`,
      ],
    }
  }
  if (node?.pending) {
    return {
      events: [{ type: 'map:removed', id, reparent: node.pending.reparent }],
      lines: [`accepted the removal of #${id}: werk restore ${id} brings it back`],
    }
  }
  const chain =
    node?.kind === 'card'
      ? [
          ...ancestors(state, id)
            .filter((up) => state.cards.get(up)?.ghost)
            .reverse(),
          id,
        ]
      : [id]
  const ids = new Set<string>()
  for (const cardId of chain) {
    // A card decided as a ghost is accepted after its attachments, so its accept sees its options as real.
    const first = state.cards.get(cardId)?.status === 'decided'
    if (!first) ids.add(cardId)
    if (node?.kind === 'card') for (const extra of attachments(state, cardId)) ids.add(extra.id)
    if (first) ids.add(cardId)
  }
  return {
    events: [...ids].map((each) => ({ type: 'map:accepted', id: each })),
    lines: [`accepted ${[...ids].map((each) => `#${each}`).join(', ')}`],
  }
}

/** Every ghost card at or below a card, deepest first, so a child leaves before its parent. */
function ghostSubtree(state: MapState, id: string): string[] {
  const below = childrenOf(state, id).flatMap((child) => (child.ghost ? ghostSubtree(state, child.id) : []))
  return [...below, id]
}

/**
 * A discard drops the ghost with its ghost descendants and their ghost options. It drops a ghost source
 * only when no remaining card, real or ghost, cites it. A real node is never dropped.
 */
export function planDiscard(state: MapState, request: { id: string }): Plan {
  const id = requireId(request.id, 'a discard')
  const node = state.cards.get(id)
  if (node?.pending?.kind === 'words')
    return { events: [{ type: 'map:proposal-discarded', id }], lines: [`discarded the pending change to #${id}: the card keeps its words`] }
  if (node?.pending) return { events: [{ type: 'map:removal-discarded', id }], lines: [`discarded the pending removal of #${id}: the card stays`] }
  const cards = node?.kind === 'card' ? ghostSubtree(state, id) : []
  const dropped = new Set(cards)
  const options = new Set<string>()
  const sources = new Set<string>()
  for (const cardId of cards) {
    for (const extra of attachments(state, cardId)) (extra.kind === 'option' ? options : sources).add(extra.id)
  }
  for (const source of [...sources]) {
    const cited = state.links.some((link) => link.type === 'supported_by' && link.to === source && !dropped.has(link.from))
    if (cited) sources.delete(source)
  }
  const ids = cards.length > 0 ? [...options, ...sources, ...cards] : [id]
  return { events: ids.map((each) => ({ type: 'map:discarded', id: each })), lines: [`discarded ${ids.map((each) => `#${each}`).join(', ')}`] }
}

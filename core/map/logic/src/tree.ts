import type { Card, Link, LinkType, MapState } from './state.ts'

/** The cards above a card, nearest first. A loop in a hand-written log ends the walk. */
export function ancestors(state: MapState, id: string): string[] {
  const seen = new Set<string>()
  const chain: string[] = []
  for (let up = state.cards.get(id)?.parent; up && !seen.has(up); up = state.cards.get(up)?.parent) {
    seen.add(up)
    chain.push(up)
  }
  return chain
}

export const isAncestor = (state: MapState, ancestor: string, id: string) => ancestors(state, id).includes(ancestor)

/** One card sits above the other, so a depends_on link between them repeats what the tree says. */
export const inLineage = (state: MapState, a: string, b: string) => isAncestor(state, a, b) || isAncestor(state, b, a)

export const childrenOf = (state: MapState, id: string): Card[] => [...state.cards.values()].filter((card) => card.parent === id)

export const linksOf = (state: MapState, id: string): Link[] => state.links.filter((link) => link.from === id || link.to === id)

export const findLink = (state: MapState, from: string, to: string, type: LinkType) =>
  state.links.find((link) => link.from === from && link.to === to && link.type === type)

/** A link of a ghost is held: it is drawn, and it goes live once both ends are real. */
export const isHeld = (state: MapState, link: Link) => Boolean(state.cards.get(link.from)?.ghost || state.cards.get(link.to)?.ghost)

/** Removes every depends_on link that now joins a card to its own ancestor or descendant. */
export function dropLineageLinks(state: MapState): void {
  state.links = state.links.filter((link) => link.type !== 'depends_on' || !inLineage(state, link.from, link.to))
}

/** Removes a node and every link that touches it. */
export function removeNode(state: MapState, id: string): void {
  state.cards.delete(id)
  state.order = state.order.filter((other) => other !== id)
  state.links = state.links.filter((link) => link.from !== id && link.to !== id)
}

/**
 * The cards that the given cards stand on: the cards themselves, then every card reached through live depends_on links, at any distance.
 * Only real decided cards count, and a card that is not decided ends its branch.
 */
export function dependencyClosure(state: MapState, ids: string[]): string[] {
  const found: string[] = []
  const queue = [...ids]
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    const card = state.cards.get(id)
    if (found.includes(id) || card?.kind !== 'card' || card.ghost || card.status !== 'decided') continue
    found.push(id)
    for (const link of state.links) if (link.type === 'depends_on' && link.from === id && !isHeld(state, link)) queue.push(link.to)
  }
  return found
}

import { childrenOf } from './tree.ts'
import type { Card, CardStatus, MapState } from './state.ts'

/** The proof of a card: the options weighed against it, the excerpts that support it, the sources it cites. Each list is in the order of adds. */
export interface Proof {
  options: Card[]
  excerpts: Card[]
  sources: Card[]
}

export function proofOf(state: MapState, id: string): Proof {
  const proof: Proof = { options: [], excerpts: [], sources: [] }
  const linked = new Set<string>()
  for (const link of state.links) {
    if (link.type === 'alternative_to' && link.to === id) linked.add(link.from)
    if (link.type === 'supported_by' && link.from === id) linked.add(link.to)
  }
  for (const each of state.order) {
    const node = state.cards.get(each)
    if (!node || !linked.has(each)) continue
    if (node.kind === 'option') proof.options.push(node)
    else if (node.kind === 'excerpt') proof.excerpts.push(node)
    else if (node.kind === 'source') proof.sources.push(node)
  }
  return proof
}

/** The first real card that refines no other, in the order of adds, or undefined when the map holds none. */
export function firstTopCard(state: MapState): Card | undefined {
  return state.order.map((id) => state.cards.get(id)).find((card) => card?.kind === 'card' && !card.ghost && card.parent === null)
}

/** A card found by a search, with how many times its terms occur. */
export interface Match {
  card: Card
  hits: number
}

export interface SearchQuery {
  terms: string[]
  /** The statuses that match. Empty means the default: decided with no term, every status with a term. */
  statuses: CardStatus[]
  /** Only the card with this id and the cards below it. */
  under?: string
}

/** The problem with a term that is not a pattern, or undefined. */
export function termProblem(term: string): string | undefined {
  try {
    new RegExp(term, 'i')
    return undefined
  } catch {
    return `${JSON.stringify(term)} is not a pattern`
  }
}

function subtreeIds(state: MapState, id: string): Set<string> {
  const ids = new Set<string>()
  const walk = (each: string) => {
    if (ids.has(each)) return
    ids.add(each)
    for (const child of childrenOf(state, each)) walk(child.id)
  }
  walk(id)
  return ids
}

const countIn = (pattern: RegExp, text: string) => text.match(pattern)?.length ?? 0

/**
 * The cards whose title, why, body or an option's why-not holds every term, most hits first, ties in the order of adds.
 * A ghost, a removed card and a node that is not a card never match. The terms are case-insensitive patterns.
 */
export function searchCards(state: MapState, query: SearchQuery): Match[] {
  const { terms, under } = query
  const statuses = query.statuses.length > 0 ? query.statuses : terms.length === 0 ? (['decided'] as CardStatus[]) : undefined
  const patterns = terms.map((term) => new RegExp(term, 'gi'))
  const within = under === undefined ? undefined : subtreeIds(state, under)
  const matches: Match[] = []
  for (const id of state.order) {
    const card = state.cards.get(id)
    if (!card || card.kind !== 'card' || card.ghost) continue
    if (within && !within.has(id)) continue
    if (statuses && !statuses.includes(card.status)) continue
    const text = [
      card.title,
      card.why,
      card.body,
      ...proofOf(state, id)
        .options.filter((o) => !o.ghost)
        .map((o) => o.whyNot),
    ].join('\n')
    const counts = patterns.map((pattern) => countIn(pattern, text))
    if (counts.some((count) => count === 0)) continue
    matches.push({ card, hits: counts.reduce((a, b) => a + b, 0) })
  }
  return matches.sort((a, b) => b.hits - a.hits)
}

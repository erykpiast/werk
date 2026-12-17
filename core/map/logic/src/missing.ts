import { headerIndex, type IndexNode } from './header-index.ts'
import { removalHolding } from './removal.ts'
import type { MapState } from './state.ts'

/** How many cards an unknown id lists as its nearest (#ui-card-page-notfound). */
export const NEAREST_MAX = 3

/** Why an address names no card the map holds: the card was removed, or no card ever had the id. */
export type MissingCard = { kind: 'removed'; id: string; title: string; at: string } | { kind: 'unknown'; id: string; nearest: IndexNode[] }

/** The number of single-character edits between two ids, case ignored. */
export function editDistance(a: string, b: string): number {
  const left = a.toLowerCase()
  const right = b.toLowerCase()
  let row = Array.from({ length: right.length + 1 }, (_, i) => i)
  for (let i = 1; i <= left.length; i++) {
    const next = [i]
    for (let j = 1; j <= right.length; j++) {
      next.push(Math.min((next[j - 1] as number) + 1, (row[j] as number) + 1, (row[j - 1] as number) + (left[i - 1] === right[j - 1] ? 0 : 1)))
    }
    row = next
  }
  return row[right.length] as number
}

/** Up to three cards whose ids are nearest to the typed id, nearest first, ties in map order. Only cards count, and a ghost never does. */
export function nearestCards(nodes: readonly IndexNode[], id: string): IndexNode[] {
  return nodes
    .filter((node) => node.kind === 'card')
    .map((node, order) => ({ node, order, distance: editDistance(node.id, id) }))
    .sort((a, b) => a.distance - b.distance || a.order - b.order)
    .slice(0, NEAREST_MAX)
    .map((each) => each.node)
}

/** What the map knows of an id that has no page: a removed node keeps its last title and the date of the removal that took it out. */
export function missingCard(state: MapState, id: string): MissingCard {
  const out = state.removed.get(id)
  if (out) return { kind: 'removed', id, title: out.title, at: removalHolding(state, id)?.at ?? '' }
  return { kind: 'unknown', id, nearest: nearestCards(headerIndex(state), id) }
}

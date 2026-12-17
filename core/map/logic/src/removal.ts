import type { Card, MapState, Removal } from './state.ts'
import { childrenOf } from './tree.ts'

/** The removal that took a node out, or undefined when the node is not out. */
export const removalHolding = (state: MapState, id: string): Removal | undefined => state.removals.find((removal) => removal.nodes.includes(id))

/** The rule that a write breaks when it names a removed node, or undefined when none of the nodes is out. */
export function outRefusal(state: MapState, ...ids: unknown[]): string | undefined {
  for (const id of ids) {
    if (typeof id !== 'string' || !state.removed.has(id)) continue
    const holder = removalHolding(state, id)?.id ?? id
    const via = holder === id ? '' : ` with #${holder}`
    return `#${id} is removed${via}: restore it first with werk restore ${holder}`
  }
  return undefined
}

function descendants(state: MapState, id: string): Card[] {
  return childrenOf(state, id).flatMap((child) => [child, ...descendants(state, child.id)])
}

/**
 * What a removal of a node takes: the node, its refines subtree unless the children move up, the options of
 * every card it takes, and each source that no remaining card cites. A node the map lacks takes itself alone.
 */
export function takenBy(state: MapState, id: string, reparent: boolean): { nodes: string[]; reparented: string[] } {
  const head = state.cards.get(id)
  if (head?.kind !== 'card') return { nodes: [id], reparented: [] }
  const reparented = reparent ? childrenOf(state, id).map((child) => child.id) : []
  const cards = [id, ...(reparent ? [] : descendants(state, id).map((card) => card.id))]
  const taken = new Set(cards)
  const attached: string[] = []
  for (const link of state.links) {
    if (link.type === 'alternative_to' && taken.has(link.to)) attached.push(link.from)
  }
  for (const link of state.links) {
    if (link.type !== 'supported_by' || !taken.has(link.from) || attached.includes(link.to)) continue
    const cited = state.links.some((other) => other.type === 'supported_by' && other.to === link.to && !taken.has(other.from))
    if (!cited) attached.push(link.to)
  }
  return { nodes: [...cards, ...attached], reparented }
}

/** The fold of a removal: the nodes leave the live map, their links wait, and the children move up when the removal says so. */
export function applyRemoval(state: MapState, id: string, reparent: boolean, at = ''): void {
  const head = state.cards.get(id)
  if (!head) return
  const { nodes, reparented } = takenBy(state, id, reparent)
  for (const child of reparented) {
    const card = state.cards.get(child)
    if (card) card.parent = head.parent
    state.parentLines.set(child, state.line)
  }
  state.removals.push({ id, nodes, reparented, parent: head.parent, at })
  const out = new Set(nodes)
  for (const node of nodes) {
    const card = state.cards.get(node)
    if (!card) continue
    card.pending = null
    state.removed.set(node, card)
    state.cards.delete(node)
  }
  state.order = state.order.filter((node) => !out.has(node))
  state.outLinks.push(...state.links.filter((link) => out.has(link.from) || out.has(link.to)))
  state.links = state.links.filter((link) => !out.has(link.from) && !out.has(link.to))
}

/** The fold of a restore: exactly the nodes of the removal come back, then the links that have both ends in. */
export function applyRestore(state: MapState, id: string): void {
  const removal = state.removals.find((each) => each.id === id)
  if (!removal) return
  state.removals = state.removals.filter((each) => each !== removal)
  for (const node of removal.nodes) {
    const card = state.removed.get(node)
    if (!card) continue
    state.removed.delete(node)
    state.cards.set(node, card)
    state.order.push(node)
  }
  const rank = (node: string) => state.rank.get(node) ?? 0
  state.order.sort((a, b) => rank(a) - rank(b))
  for (const child of removal.reparented) {
    const card = state.cards.get(child)
    if (card && card.parent === removal.parent) card.parent = removal.id
  }
  const back = (link: { from: string; to: string }) => state.cards.has(link.from) && state.cards.has(link.to)
  state.links.push(...state.outLinks.filter(back))
  state.outLinks = state.outLinks.filter((link) => !back(link))
}

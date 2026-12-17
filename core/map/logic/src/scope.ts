import { deriveMarks } from './marks.ts'
import type { Card, MapState } from './state.ts'
import { isHeld } from './tree.ts'

const MENTION = /#([a-z0-9][a-z0-9-]*)/g

/**
 * The cards that keep a build of a subtree from starting: every open or proto card in the first tier of the plan scope (#plan-scope). The first tier is the subtree
 * and every card that a subtree card links, by a depends_on link or by its id written in its title, why or body. A postponed card is out of the scope and its
 * children with it, and the walk goes no further below an open or proto card. The second tier is context and never blocks, so it is not read here.
 * The list holds each card once, in the order the walk found it.
 */
export function scopeBlockers(state: MapState, subtree: string): string[] {
  const marks = deriveMarks(state)
  const real = (card: Card | undefined): card is Card => card?.kind === 'card' && !card.ghost
  const waiting = (card: Card) => (card.status === 'open' || card.status === 'proto') && !marks.postponed.has(card.id)
  const blockers: string[] = []
  const block = (card: Card) => {
    if (!blockers.includes(card.id)) blockers.push(card.id)
  }

  const inside: Card[] = []
  const queue = [state.cards.get(subtree)]
  for (let card = queue.shift(); card !== undefined || queue.length > 0; card = queue.shift()) {
    if (!real(card) || inside.includes(card) || marks.postponed.has(card.id)) continue
    inside.push(card)
    if (waiting(card)) {
      block(card)
      continue
    }
    for (const id of state.order) {
      const child = state.cards.get(id)
      if (child?.parent === card.id) queue.push(child)
    }
  }

  for (const card of inside) {
    const linked = new Set<string>()
    for (const link of state.links) if (link.type === 'depends_on' && link.from === card.id && !isHeld(state, link)) linked.add(link.to)
    for (const match of `${card.title}\n${card.why}\n${card.body}`.matchAll(MENTION)) linked.add(match[1] as string)
    for (const id of linked) {
      const other = state.cards.get(id)
      if (real(other) && waiting(other)) block(other)
    }
  }
  return blockers
}

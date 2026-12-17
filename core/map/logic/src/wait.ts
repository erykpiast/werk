import type { MapState } from './state.ts'
import { isHeld } from './tree.ts'

/** The cards that carry a mark. Nothing in the fold writes a mark: the derivation of marks hands them in. */
export interface Marks {
  stale?: ReadonlySet<string>
  paused?: ReadonlySet<string>
  /** The cards that a postponement holds. A postponed card stays open and waits for nothing. */
  postponed?: ReadonlySet<string>
}

export const NO_MARKS: Marks = {}

/**
 * The basis of a card: its parent and every depends_on target. A ghost counts its held links too.
 * A real card counts only the links that are live, so a ghost target is no basis of a real card.
 */
export function basisOf(state: MapState, id: string): string[] {
  const card = state.cards.get(id)
  if (!card) return []
  const basis = card.parent === null ? [] : [card.parent]
  for (const link of state.links) {
    if (link.type !== 'depends_on' || link.from !== id) continue
    if (!card.ghost && isHeld(state, link)) continue
    if (!basis.includes(link.to)) basis.push(link.to)
  }
  return basis.filter((each) => state.cards.has(each))
}

/** The basis cards that do not hold: open, proto or stale. A decided basis that is paused still holds. */
export function brokenBasis(state: MapState, id: string, marks: Marks = NO_MARKS): string[] {
  return basisOf(state, id).filter((each) => state.cards.get(each)?.status !== 'decided' || marks.stale?.has(each))
}

/** The basis that a card waits on, or an empty list when it does not wait. A decided card, or one that carries a mark, never waits. */
export function waitsOn(state: MapState, id: string, marks: Marks = NO_MARKS): string[] {
  const card = state.cards.get(id)
  if (!card || card.status === 'decided') return []
  if (marks.stale?.has(id) || marks.paused?.has(id) || marks.postponed?.has(id)) return []
  return brokenBasis(state, id, marks)
}

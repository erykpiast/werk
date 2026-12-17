import { decideCheck, formatMissing } from '../decide.ts'
import type { Plan } from '../events.ts'
import { confirmProblem, deriveMarks } from '../marks.ts'
import { Refusal } from '../refusal.ts'
import type { MapState } from '../state.ts'
import { normalizeId, requireId } from './shared.ts'

export interface RederiveRequest {
  id: string
  /** The depends_on targets whose link reason the reviewer read. */
  confirm?: string[]
  /** `decided` runs the decide check on the card once its marks are clear. */
  status?: string
}

/**
 * A rederive clears the stale marks of one card when its confirm list is complete. A card with no stale mark writes nothing.
 * With the decided status, the card must also pass the decide check once the marks are clear.
 */
export function planRederive(state: MapState, request: RederiveRequest): Plan {
  const id = requireId(request.id, 'a rederive')
  if (request.status !== undefined && request.status !== 'decided') throw new Refusal('a rederive takes the status decided, or none')
  if (state.cards.get(id)?.kind !== 'card') throw new Refusal(`no card #${id} in the map`)
  const marks = deriveMarks(state)
  if (!marks.stale.has(id)) return { events: [], lines: [`#${id} carries no stale mark: nothing to confirm`] }
  const confirm = (request.confirm ?? []).map(normalizeId).filter((each) => each !== '')
  const problem = confirmProblem(state, id, confirm, marks)
  if (problem !== undefined) throw new Refusal(problem)
  if (request.status === 'decided') {
    const reviewed = { ...state, reviews: new Map(state.reviews).set(id, state.line + 1) }
    const missing = decideCheck(reviewed, id, deriveMarks(reviewed))
    if (missing.length > 0) throw new Refusal(formatMissing(id, missing))
  }
  return { events: [{ type: 'map:rederived', id, confirm }], lines: [`#${id} is confirmed: its stale marks are clear`] }
}

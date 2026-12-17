import type { Rederived } from '../events.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'
import { confirmProblem, deriveMarks } from '../marks.ts'
import { outRefusal } from '../removal.ts'

const check: WriteCheck<Rederived> = (state, { id, confirm }) => {
  const out = outRefusal(state, id)
  if (out) return out
  if (state.cards.get(id)?.kind !== 'card') return `no card #${id} in the map`
  if (!Array.isArray(confirm) || confirm.some((target) => typeof target !== 'string')) return 'a confirm lists card ids'
  const marks = deriveMarks(state)
  if (!marks.stale.has(id)) return `#${id} carries no stale mark, so there is nothing to confirm`
  return confirmProblem(state, id, confirm, marks)
}

/** A confirm records a review of the card, and every stale mark older than it ends. */
export function registerRederived(registry: FoldRegistry): void {
  registry.register<Rederived>(
    'map:rederived',
    (state, { id }) => {
      state.reviews.set(id, state.line)
    },
    check,
  )
}

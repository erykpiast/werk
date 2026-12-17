import { decideCheck, formatMissing } from '../decide.ts'
import type { StatusSet } from '../events.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'
import { deriveMarks } from '../marks.ts'
import { isRoot, oneOf } from '../state.ts'

const STATUSES = ['open', 'proto', 'decided'] as const

const check: WriteCheck<StatusSet> = (state, { id, status }) => {
  const card = state.cards.get(id)
  if (card?.kind !== 'card') return `no card #${id} in the map`
  if (!oneOf(STATUSES, status)) return `a status is open, proto or decided, not ${JSON.stringify(status)}`
  if (isRoot(id)) return `#${id} is a top card: it is decided from the moment the map is created`
  if (card.status === status) return `#${id} is already ${status}`
  if (card.status === 'decided') return `#${id} is decided and frozen: a decided card is reopened with a reason, never set to ${status}`
  if (status !== 'decided') return undefined
  const missing = decideCheck(state, id, deriveMarks(state))
  return missing.length > 0 ? formatMissing(id, missing) : undefined
}

/** A status change moves one card and never changes its words. A move to decided runs the decide check. */
export function registerStatusSet(registry: FoldRegistry): void {
  registry.register<StatusSet>(
    'map:status-set',
    (state, { id, status }) => {
      const card = state.cards.get(id)
      if (card) card.status = status
      state.postponed.delete(id)
    },
    check,
  )
}

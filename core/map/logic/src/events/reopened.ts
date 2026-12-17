import type { Reopened } from '../events.ts'
import { REOPEN_REASONS } from '../events.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'
import { outRefusal } from '../removal.ts'
import { isRoot, oneOf } from '../state.ts'

const check: WriteCheck<Reopened> = (state, { id, reason, why }) => {
  const out = outRefusal(state, id)
  if (out) return out
  const card = state.cards.get(id)
  if (card?.kind !== 'card') return `no card #${id} in the map`
  if (isRoot(id)) return `#${id} is a top card: it is decided from the moment the map is created, so it has nothing to reopen`
  if (card.ghost) return `#${id} is proposed and not decided: there is nothing to reopen`
  if (!oneOf(REOPEN_REASONS, reason)) return `a reopen is postponed, invalidated or rejected, not ${JSON.stringify(reason)}`
  if (why != null && typeof why !== 'string') return 'the why of a reopen is text'
  if (card.status !== 'decided' && !state.postponed.has(id)) return `#${id} is ${card.status}: only a decided card or a postponed card is reopened`
  return undefined
}

/**
 * A reopen sets the card open. Postponed holds the card and pauses everything downstream; invalidated and rejected
 * record a change that marks the next hop. Either way, an earlier postponement of the card ends.
 */
export function registerReopened(registry: FoldRegistry): void {
  registry.register<Reopened>(
    'map:reopened',
    (state, { id, reason, why, at }) => {
      const card = state.cards.get(id)
      if (card) card.status = 'open'
      state.postponed.delete(id)
      if (reason === 'postponed') state.postponed.set(id, { why: why ?? '', at, line: state.line })
      else state.changes.push({ id, kind: reason, why: why ?? '', at, line: state.line })
    },
    check,
  )
}
